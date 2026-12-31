import { sparkleLayer } from './pet_sparkle.ts';
import { petActions, setPetAction } from './pet_actions.ts';
import { petLabel, petTransText } from './pet_label.ts';
import { petElements } from './pet_elements.ts';
import { openCraft, skillNames, type Skill } from './craft.ts';
import { isAppraisalBook, isRefineBook, learners } from './refine.ts';
import { equipBlockReason, hasSet, itemLabel, setInfo } from './equipment_sets.ts';
// 状态条、道具栏、宠物栏的临时界面（只求能用，正式界面以后由设计岗位做）。
import type { StatusStore, Item, Magic } from '../net/status.ts';
import { FOOT_GEAR, PET_SLOTS, petFoot, petGearSlot, petSlotMask } from './pet_equipment.ts';
import { partyTarget } from './quick_heal.ts';
import { vanishesOnDrop } from './bag_clean.ts';
import { bagSlots as sortedSlots, category, groups } from './bag_view.ts';
import { EQUIP_SLOTS } from '../net/status.ts';
import { SpritePreview } from './charmake.ts';
import { gfxFrameUrl, loadSpr, PET_PREVIEW_DIR, PET_PREVIEW_DIRS, pickPreviewSeq, pickStillOrPreviewFrame } from '../sprites.ts';
import { toGbk } from '../net/saproto.ts';
import { claimSlot, uiUrl, meta, imgButton, showBottomLine } from './skin.ts';
import { attrBars, setElementGems } from './bars.ts';
import { loadPetBase, petBaseReady, petGrowth, type GrowthResult } from './petgrowth.ts';
import { growthStrip, paw } from './pet_appraisal.ts';
import RIDES from '../data/crowd_rides.json' with { type: 'json' };
import { sfx } from '../sfx.ts';

const EQUIP_NAMES = ['头', '身体', '手', '饰品1', '饰品2', '腰带', '盾', '鞋', '手套'];
/** 道具种类名（服务端 include/item.h 的 ITEM_CATEGORY） */
const TYPE_NAMES: Record<number, string> = {
  0: '拳套（武器）', 1: '斧（武器）', 2: '棍（武器）', 3: '枪（武器）', 4: '弓（武器）', 5: '盾', 6: '头盔', 7: '铠甲／衣服',
  8: '手环（饰品）', 9: '乐器（饰品）', 10: '项链（饰品）', 11: '戒指（饰品）', 12: '腰带（饰品）', 13: '耳环（饰品）', 14: '鼻环（饰品）', 15: '护身符（饰品）',
  16: '杂物', 17: '回旋镖（武器）', 18: '投掷物（武器）', 19: '投掷物（武器）', 20: '料理', 24: '腰带', 25: '盾', 26: '鞋', 27: '手套', 30: '合成素材',
};
/** 道具能在什么时候用（服务端 ITEM_FIELD：0 都行 1 战斗中 2 平时） */
/** 平时用、要选道具的宠物技能 */
const MERGE_SKILLS = /加工|料理|合成|炼金/;
const INSLAY_SKILLS = /镶宝石|镶嵌/;
export const INSLAY_SKILL_ID = 572;
export type CraftMode = 'merge' | 'inslay' | 'repair';
function craftMode(sk: { id: number; name: string; field: number }): CraftMode {
  return sk.id === 540 ? 'repair' : isInslaySkill(sk) ? 'inslay' : 'merge';
}
export interface CraftSnapshotItem { name: string; n: number; memo: string }
export function isInslaySkill(sk: { id?: number; name: string; field: number }): boolean {
  return sk.field === 2 && (sk.id === INSLAY_SKILL_ID || INSLAY_SKILLS.test(sk.name));
}
export function isCraftSkill(sk: { id?: number; name: string; field: number }): boolean {
  return sk.field === 2 && (sk.id === 540 || sk.id === 202 || MERGE_SKILLS.test(sk.name) || isInslaySkill(sk));
}
function craftLimit(mode: CraftMode, item: Item) {
  const count = item.pile || 1;
  if (mode === 'merge' || count === 1) return count;
  if (mode === 'inslay' && item.type === 22) return Math.min(3, count);
  if (mode === 'repair' && (item.type === 16 || item.type === 21)) return 1;
  return 0;
}

export function canSubmitCraft(mode: CraftMode, picked: number[], items: (Item | null)[], bagCapacity = items.length - EQUIP_SLOTS): boolean {
  if (picked.length < 2) return false;
  if (mode === 'repair' && picked.length !== 2) return false;
  if (mode !== 'merge') {
    if (picked.length > 4) return false;
    let gems = 0;
    for (const slot of picked) {
      const it = items[slot];
      if (slot < EQUIP_SLOTS || !it || picked.filter(x => x === slot).length > craftLimit(mode, it)) return false;
      if (mode === 'inslay' && it.type === 22) gems++;
    }
    if (gems === picked.length) return false;
    return true;
  }
  return picked.length <= bagCapacity;
}
export function summarizeCraftResult(
  mode: CraftMode,
  ok: number,
  before: (CraftSnapshotItem | null)[],
  after: (Item | null)[],
): string {
  if (mode === 'repair') return ok ? '装备修复完成。' : '修复失败，请检查材料和装备耐久度。';
  if (!ok) {
    return mode === 'inslay'
      ? '没有镶成（需要 1 件可镶嵌的精工装备和 1~3 颗宝石，且不能超过 3 颗上限）。聊天栏可能有服务端的说明'
      : '没有做成（这些道具不能合成，或者身上没有空位）。聊天栏可能有服务端的说明';
  }
  const gone: string[] = [], got: string[] = [], updated: string[] = [];
  const label = (name: string, n: number) => n > 1 ? name + ' ×' + n : name;
  for (let i = EQUIP_SLOTS; i < Math.max(before.length, after.length); i++) {
    const a = before[i], b = after[i];
    const kept = a && b && a.name === b.name ? Math.min(a.n, b.pile || 1) : 0;
    if (a && a.n > kept) gone.push(label(a.name, a.n - kept));
    if (b && (b.pile || 1) > kept) got.push(label(b.name, (b.pile || 1) - kept));
    if (a && b && a.name === b.name && a.memo !== (b.memo ?? '')) updated.push(b.name);
  }
  if (mode === 'inslay') {
    return `✓ 镶嵌完成（${updated.join('、') || got.join('、') || '装备已更新'}），用掉了 ${gone.join('、') || '—'}`;
  }
  return `✓ 做成了「${got.join('、') || '？'}」，用掉了 ${gone.join('、') || '—'}`;
}
const FIELD_NAMES = ['战斗中和平时都能用', '只能在战斗中用', '只能在平时用'];
/** 装备前后对比看的数值 */
const BONUS_KEYS = [['atk', '攻击'], ['def', '防御'], ['quick', '敏捷'], ['charm', '魅力'], ['maxHp', '耐久力上限'], ['maxMp', '气力上限']] as const;
/** 道具种类 -> 装备位（照服务端 item.c 的 ITEM_getEquipPlace；饰品先放饰品1，满了放饰品2） */
export function equipSlotOf(type: number, items: (Item | null)[], wearer?: StatusStore): number {
  // 与 ITEM_getEquipPlace 相同，二刀流主手非弓且副手空闲时优先装副手。
  if ([0,1,2,3,17,18,19].includes(type) && items[2] && items[2].type !== 4 && !items[6] &&
      wearer?.prof?.cls === 1 && wearer.proSkills?.some(k => k?.id === 43)) return 6;
  if ([0, 1, 2, 3, 4, 17, 18, 19].includes(type)) return 2;   // 拳套、斧、棍、枪、弓、回旋镖、投掷物
  if (type === 6) return 0;
  if (type === 7) return 1;
  if (type >= 8 && type <= 15) {
    // 服务端不让同时戴两件同种饰品（char_item.c 的 CHAR_moveItemFromItemBoxToEquip：另一格是同种就不准换）：
    // 已经戴着同种的，就换下那一件；否则先放空格，都满了换饰品1（M8 实测：护身符+红玉的手环时双击杉的手环没反应）
    if (items[3]?.type === type) return 3;
    if (items[4]?.type === type) return 4;
    return items[3] ? (items[4] ? 3 : 4) : 3;
  }
  return ({ 24: 5, 25: 6, 26: 7, 27: 8 } as Record<number, number>)[type] ?? -1;
}

/** 背包装备拖到穿戴栏时计算目标装备位：饰品尊重拖入的饰品1/2（另一格同种时替换同种格），其余装备落到合法部位；不可穿戴返回 -1 */
export function resolveEquipDropSlot(item: Item, targetSlot: number, items: (Item | null)[], wearer?: StatusStore): number {
  if (item.slot < EQUIP_SLOTS || targetSlot < 0 || targetSlot >= EQUIP_SLOTS) return -1;
  if (item.type >= 31 && item.type <= 37) return -1;
  const fallback = equipSlotOf(item.type, items, wearer);
  if (fallback < 0) return -1;
  if (item.type >= 8 && item.type <= 15 && (targetSlot === 3 || targetSlot === 4)) {
    const other = targetSlot === 3 ? 4 : 3;
    return items[other]?.type === item.type ? other : targetSlot;
  }
  return fallback;
}

/** 识别非战斗可用的滋润/治愈/恩惠等回复精灵（排除仅战斗可用和气绝复活类） */
export function isFieldHealMagic(m: Magic | null | undefined): m is Magic {
  if (!m || m.field === 1) return false;
  if (/气绝/.test(m.memo) || /^复活/.test(m.name)) return false;
  return (/耐久力/.test(m.memo) && /回复|恢复/.test(m.memo)) || /滋润|治愈|恩惠/.test(m.name);
}

/** 列出当前装备位（0~8）上可在非战斗使用的回复精灵 */
export function fieldHealMagics(magics: (Magic | null)[]): Magic[] {
  const out: Magic[] = [];
  for (let slot = 0; slot < EQUIP_SLOTS; slot++) {
    const m = magics[slot];
    if (isFieldHealMagic(m)) out.push(m);
  }
  return out;
}

/** 道具/宠物图标：图号先按"地图图素编号"换成图片编号（和静态 NPC 一样），再取图 */
export async function iconUrl(no: number): Promise<string | null> {
  return (await iconInfo(no))?.url ?? null;
}
/** 道具图原尺寸和偏移（造型的静止图），原版道具图按自己的偏移画在格子中心 */
type IconInfo = { url: string; w: number; h: number; ox: number; oy: number };
const iconInfoCache = new Map<number, Promise<IconInfo | null>>();
function iconInfo(no: number): Promise<IconInfo | null> {
  // 公仔部件的原图号指向其他素材（含骑乘帧），只在图标界面使用独立图。
  if (no >= 41052 && no <= 41066) {
    return Promise.resolve({ url: `/item-icons/${no}.png`, w: 44, h: 44, ox: -22, oy: -22 });
  }
  let p = iconInfoCache.get(no);
  if (!p) {
    p = loadSpr(no).then((d) => {
      const f = pickStillOrPreviewFrame(d);
      if (!f) { iconInfoCache.delete(no); return null; }
      // 南瓜、南瓜派与披风同造型 101777 共用位图，不能覆盖其动画帧。
      const url = no >= 28550 && no <= 28552 ? `/item-icons/${no}.png` : gfxFrameUrl(f.bmp);
      return { url, w: f.w, h: f.h, ox: f.ox, oy: f.oy };
    });
    iconInfoCache.set(no, p);
  }
  return p;
}
/** 原版字色表（loadrealbin.h FontPal，_SA_VERSION_25）：道具名按道具自带的颜色号上色 */
export const FONT_PAL = ['#ffffff', '#00ffff', '#ff00ff', '#4848fa', '#ffea39', '#a0f43a', '#b53817', '#a0a0a4', '#a6caf0', '#c0dcc0'];
/** 人物转生数文字与色号（原版 menu.cpp TransmigrationStr / Transmigrationcolor；0 转不显示，1~5 转显示 壹~伍）。
 *  12-17 开了六转：第 6 转显示「陆」，颜色原版客户端没有，用青色 */
const TRANS_STR = ['', '壹', '贰', '参', '肆', '伍', '陆'];
const TRANS_COL = [0, 4, 5, 3, 6, 2, 1];
/** 宠物名字按转生数上色（原版色板 FONT_PAL：0 转白、1 转黄、2 转绿） */
const PET_TRANS_COL = [0, 4, 5];
const petNameColor = (trn = 0) => FONT_PAL[PET_TRANS_COL[Math.max(0, Math.min(2, trn))]] ?? FONT_PAL[0];
/** 道具窗格子中心（底图 26455 里的像素）：装备位按原版 InitItem 的 _ITEM_EQUIP_EXTRA 排法，下面背包 5×3 一页 */
const EQUIP_XY: [number, number][] = [[107, 34], [107, 83], [56, 83], [157, 34], [56, 34], [107, 132], [157, 83], [157, 132], [56, 132]];
const BAG_X0 = 52, BAG_Y0 = 200, BAG_DX = 51, BAG_DY = 48, BAG_PAGE = 15;
function iconImg(no: number): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'icon';
  iconUrl(no).then((u) => { if (u) img.src = u; });
  return img;
}

/** 人物、宠物、道具窗能看的一个人：自己（id 'self'）或一个伙伴（M9，以后最多 4 个） */
export interface PanelMember {
  id: string;
  name: string;
  level: number;
  /** 在队里（伙伴才有意义） */
  inParty: boolean;
  /** 人物窗称号那一行写的（伙伴写性格） */
  note?: string;
  awakened?: boolean;
  manualStats?: boolean;
  /** 伙伴在服务端的人物名（队伍名单里显示的是这个，跟 name 可能不同） */
  charName?: string;
}

/** 选人小窗的上边：点在屏幕下半就往上弹（12-16 老板：屏幕最下面一截常被 Dock 或浏览器底栏盖住，往下弹看不全），放不下再往下 */
function popTop(y: number, h: number): number {
  if (y > innerHeight / 2 && y - h - 8 >= 4) return y - h - 8;
  return Math.max(4, Math.min(y + 8, innerHeight - h - 4));
}

const PET_ACTION_Y = 281;

export class Panels {
  private bar: HTMLDivElement;
  private inv: HTMLDivElement;
  private petBox: HTMLDivElement;
  private petPreview?: { gfx: number; view: SpritePreview };
  /** 窗口正在看的那个人的状态；看自己时就是 selfStatus */
  private status: StatusStore;
  private selfStatus: StatusStore;
  /** 正在看谁：'self' 或伙伴 id */
  viewing = 'self';
  /** 能切换看的人（第一个是自己）。只有自己一个时不出成员牌 */
  members: () => PanelMember[] = () => [];
  /** 伙伴的状态（不在线返回 null） */
  statusOf: (id: string) => StatusStore | null = () => null;
  /** 把自己身上的道具/宠物交给某个伙伴，从伙伴身上收回 */
  onGiveItem: (slot: number, to: string) => void = () => {};
  onTakeItem: (from: string, slot: number) => void = () => {};
  onSortPets: (from: string, slot: number, pet: number, to: string, dest: number, other: number) => Promise<string> = async () => '当前不能整理宠物。';
  onGivePet: (no: number, to: string) => void = () => {};
  onTakePet: (from: string, no: number) => void = () => {};
  companionPetTransHint: (id: string) => string = () => '';
  onCompanionPetTrans: (from: string, no: number) => void = () => {};
  /** 人物窗看伙伴时左下那颗钮：在队里是“离队”，不在队里是“带路”去找他 */
  onMemberAction: (id: string) => void = () => {};
  /** 窗口左边那一列成员牌 */
  memberShortcut: () => { label: string; click: () => void } | null = () => null;
  private memberBar: HTMLDivElement;
  private memberKey = '';
  /** 用道具；target 照原版 ID 包：0 自己、1~5 第几只宠物（+1）、6~10 第几个队友（+6）（server gmsv_server_recv.c Callfromcli_Util_getTargetCharaindex） */
  onUseItem: (slot: number, target?: number) => void = () => {};
  /** 非战斗从道具栏手动施放回复精灵（发 MU，需外部接线到 session.useMagic） */
  onUseMagic?: (slot: number, target: number) => void;
  /** 当前是否处于战斗中（需外部接线，未接时默认 false） */
  inBattle: () => boolean = () => false;
  /** 把宠物丢在地上 */
  onDropPet: (member: string, no: number) => void = () => {};
  onMovePetItem: (pet: number, from: number) => void = () => {};
  onMoveItem: (from: number, to: number) => void = () => {};
  onSelectPet: (no: number) => void = () => {};
  /** 骑上第 no 只宠物；-1 是下来 */
  battleMount: (s: StatusStore) => { slot: number; hp: number } | undefined = () => undefined;
  private rideSlotOf(s: StatusStore) { return this.battleMount(s)?.slot ?? s.player.ridePetNo ?? -1; }
  onRide: (no: number) => void = () => {};
  onTraining: (id: string) => void = () => {};
  onSkillUp: (stat: number, id?: string) => void = () => {};
  /** 宠物改名（发 KN，空串恢复原名） */
  onRenamePet: (no: number, name: string) => void = () => {};
  /** 自己写称号（发 FT，空串清空） */
  onRenameCompanion: (id: string, name: string) => void = () => {};
  onSetTitle: (title: string) => void = () => {};
  /** 人物状态窗右上的职业图标点了（开关职业技能窗） */
  onProfession: (status: StatusStore) => void = () => {};
  onProfessionUpdate: (status: StatusStore) => void = () => {};
  /** 状态栏上额外的按钮（声音、画质），文字每次重画时现取 */
  extraButtons: { label: () => string; click: () => void }[] = [];
  private charBox: HTMLDivElement;
  /** 改名/改称号共用的小窗（原版 menu.cpp pActMenuWnd3，底图 CG_NAME_CHANGE_WND = 26049） */
  private nameBox: HTMLDivElement;
  private nameMode: { mode: 'title' } | { mode: 'pet'; petNo: number } | null = null;

  constructor(host: HTMLElement, status: StatusStore) {
    this.status = status;
    this.selfStatus = status;
    this.memberBar = el('div', 'sk-members faces'); this.memberBar.hidden = true;
    this.bar = el('div', 'statusbar');
    this.inv = el('div', 'panel'); this.inv.id = 'inventory'; this.inv.hidden = true;
    this.petBox = el('div', 'panel'); this.petBox.id = 'pets'; this.petBox.hidden = true;
    this.charBox = el('div', 'panel'); this.charBox.id = 'character'; this.charBox.hidden = true;
    this.nameBox = el('div', 'panel'); this.nameBox.id = 'nameChange'; this.nameBox.hidden = true;
    const pets = el('div', 'pet-layout');
    pets.append(this.petTeam, this.petBox);
    host.append(this.bar, this.inv, pets, this.charBox, this.nameBox, this.memberBar);
    this.bar.hidden = true;
  }

  show() { this.bar.hidden = false; this.render('P'); }
  /** Esc 用（ui/esc.ts）：道具、宠物、人物三个窗，以及改名/改称号小窗 */
  boxOpen(k: 'items' | 'pets' | 'status') { return !this.box(k).hidden; }
  closeBox(k: 'items' | 'pets' | 'status') { const b = this.box(k); if (!b.hidden) this.toggle(b); }
  get nameOpen() { return !this.nameBox.hidden; }
  closeName(silent = false) {
    const wasOpen = !this.nameBox.hidden;
    this.nameBox.hidden = true;
    this.nameMode = null;
    if (wasOpen) {
      showBottomLine('');
      if (!silent) sfx.no(203);
    }
  }
  private box(k: 'items' | 'pets' | 'status') { return k === 'items' ? this.inv : k === 'pets' ? this.petBox : this.charBox; }
  toggle(box: HTMLDivElement) {
    // 原版同一边一次只开一个窗口：道具窗在右边，人物、宠物在左边（skin.ts 的 claimSlot）
    if (box.hidden) claimSlot(box === this.inv ? 'right' : 'left', box, () => this.closeBox(this.which(box)));
    if (box === this.petBox && box.hidden && document.documentElement.classList.contains('skin') && meta(26044)) {
      claimSlot('right', box, () => this.closeBox('pets'));
      if (!this.status.pets[this.petNo]) this.petNo = Math.max(0, this.status.pets.findIndex(Boolean));
      this.petPage = this.status.pets[this.petNo] ? 'status' : 'list';
      this.petTeam.parentElement!.scrollTop = 0;
      if (!petBaseReady()) void loadPetBase().then(() => {
        if (box.hidden) return;
        this.teamKey = '';
        this.renderPets();
      });
    }
    box.hidden = !box.hidden;
    if (box.hidden) {
      if (box === this.inv && this.gearPet !== null) { this.invSel = -1; this.gearPet = null; this.equipNote = ''; }
      this.closePopup(); showBottomLine('');
      if (box === this.charBox && this.nameMode?.mode === 'title') this.closeName(true);
      if (box === this.petBox) {
        this.stopPetPreview();
        this.merge = this.mergeBefore = null;
        this.mergeNote = '';
      }
      if (box === this.petBox && this.nameMode?.mode === 'pet') this.closeName(true);
    }
    this.onOpenChange(this.which(box), !box.hidden);
    this.render(box === this.inv ? 'I' : box === this.petBox ? 'K' : 'C', this.viewing);
    this.renderMembers();
  }

  /** 切换窗口看的人（自己 / 伙伴）。三个窗一起换，开着的重画 */
  setView(id: string) {
    const st = id === 'self' ? this.selfStatus : this.statusOf(id);
    if (!st) id = 'self';
    if (id === this.viewing && st === this.status) { this.renderMembers(); return; }
    this.closePopup();
    this.closeCraft();
    this.viewing = id;
    this.status = st ?? this.selfStatus;
    this.onProfessionUpdate(this.status);
    this.gearPet = null; this.invSel = -1; this.invPage = 0; this.petPage = 'list'; this.petNo = 0; this.charPage = 'main';
    this.equipNote = ''; this.equipBefore = null; this.merge = null; this.mergeNote = '';
    if (this.nameMode) this.closeName(true);
    if (!this.charBox.hidden) this.renderChar();
    if (!this.petBox.hidden) this.renderPets();
    if (!this.inv.hidden) this.renderInventory();
    this.renderMembers();
  }
  /** 打开人物窗并切到某人 */
  openAs(id: string) {
    this.setView(id);
    if (this.charBox.hidden) this.toggle(this.charBox);
  }
  openPetAs(id: string, slot: number) {
    this.setView(id);
    if (this.viewing !== id || !this.status.pets[slot]) return;
    this.petNo = slot;
    this.petPage = 'status';
    if (this.petBox.hidden) this.toggle(this.petBox);
    else this.renderPets();
  }
  get viewingCompanion() { return this.viewing !== 'self'; }

  /**
   * 成员牌：人物、宠物、道具窗任一个开着、而且有伙伴时，在左边窗口右侧竖着排一列（自己在最上面），
   * 点谁三个窗就一起换成看谁。姓名放在头像提示里。
   */
  renderMembers() {
    const list = this.members();
    const anyOpen = !this.charBox.hidden || !this.petBox.hidden || !this.inv.hidden;
    if (this.viewing !== 'self' && !list.some((m) => m.id === this.viewing)) { this.setView('self'); return; }
    if (!this.petBox.hidden && this.petBox.classList.contains('sk-full')) {
      this.memberBar.hidden = true;
      this.memberKey = '';
      const current = this.viewing === 'self' ? this.selfStatus : this.statusOf(this.viewing);
      if (current !== this.status) { this.setView(current ? this.viewing : 'self'); return; }
      this.renderPetTeam();
      return;
    }
    const shortcut = this.charBox.hidden ? null : this.memberShortcut();
    this.memberBar.hidden = !anyOpen || (list.length < 2 && !shortcut);
    if (this.memberBar.hidden) { this.memberKey = ''; return; }
    const noLeft = this.charBox.hidden && this.petBox.hidden;
    // 伙伴走一步也会通知一次，内容没变就不重画（免得鼠标指着的牌一闪一闪）
    const faces = list.map(m => m.id === 'self' ? this.selfStatus.face : this.statusOf(m.id)?.face);
    const key = JSON.stringify([list, faces, noLeft, shortcut?.label]);
    if (key === this.memberKey) {
      list.forEach(({ id }, i) => {
        const button = this.memberBar.children[i];
        const on = id === this.viewing;
        if (button.classList.contains('on') === on) return;
        button.classList.toggle('on', on);
        button.setAttribute('aria-pressed', String(on));
      });
      return;
    }
    this.memberKey = key;
    this.memberBar.classList.toggle('no-left', noLeft);
    this.memberBar.replaceChildren();
    for (const [i, m] of list.entries()) {
      const b = el('button', 'sk-member noskin' + (m.id === this.viewing ? ' on' : '') + (m.id !== 'self' && !m.inParty ? ' away' : ''));
      b.type = 'button';
      const face = faces[i], img = el('img');
      img.alt = ''; img.draggable = false;
      const fallback = () => img.replaceWith(el('b', '', m.id === 'self' ? '自己' : m.name));
      img.onerror = fallback;
      b.append(img, el('span', '', `Lv${m.level}`));
      if (face) void iconUrl(face).then(url => { if (url) img.src = url; else fallback(); }, fallback);
      else fallback();
      b.setAttribute('aria-label', `${m.id === 'self' ? '自己' : m.name} Lv${m.level}${m.inParty ? '' : ' 不在队'}`);
      b.setAttribute('aria-pressed', String(m.id === this.viewing));
      b.title = m.id === 'self' ? '看自己的状况、宠物、道具' : `看${m.name}的状况、宠物、道具${m.inParty ? '' : '（不在队里）'}`;
      b.onclick = () => { if (m.id !== this.viewing) { sfx.no(202); this.setView(m.id); } };
      const validDrop = () => {
        const d = this.draggingItem;
        return d && this.inventoryOpen && d.owner === this.status && d.slot >= EQUIP_SLOTS &&
          d.owner.items[d.slot] === d.item && m.id !== this.viewing &&
          this.members().some(target => target.id === m.id && (target.id === 'self' || target.inParty)) ? d : null;
      };
      b.ondragover = e => {
        if (!validDrop()) return;
        e.preventDefault();
        b.classList.add('drop-over');
      };
      b.ondragleave = () => b.classList.remove('drop-over');
      b.ondrop = e => {
        e.preventDefault();
        b.classList.remove('drop-over');
        const d = validDrop();
        if (!d) return;
        this.draggingItem = null;
        if (this.viewing === 'self') this.onGiveItem(d.slot, m.id);
        else if (m.id === 'self') this.onTakeItem(this.viewing, d.slot);
        else this.onPass(this.viewing, m.id, 'item', d.slot);
      };
      this.memberBar.append(b);
    }
    if (shortcut) {
      const b = el('button', 'noskin member-action', shortcut.label);
      b.title = shortcut.label === '召回' ? '召回已招募的离队伙伴' : '寻找、邀请或重新连接伙伴';
      b.onclick = () => this.memberShortcut()?.click();
      this.memberBar.append(b);
    }
  }
  private which(box: HTMLDivElement) { return box === this.inv ? 'items' : box === this.petBox ? 'pets' : 'status'; }
  /** 窗口右上角的“关闭” */
  private closeBtn(box: HTMLDivElement) { const b = el('button', 'sk-close', '关闭'); b.onclick = () => this.toggle(box); return b; }
  /** 底部菜单用：开关道具、宠物、人物窗 */
  toggleItems() { this.toggle(this.inv); }
  togglePets() { this.toggle(this.petBox); }
  toggleStatus() { this.toggle(this.charBox); }
  /** 窗口开关时通知（底部菜单的按钮跟着按下/弹起） */
  onOpenChange: (which: 'items' | 'pets' | 'status', open: boolean) => void = () => {};
  get inventoryOpen() { return !this.inv.hidden; }

  /** 状态包到了要重画。其他队员的宠物变化也更新全队格子。 */
  render(kind: string, from = 'self') {
    if (kind === 'I') this.refreshBag?.();
    if (kind === 'P' && from === 'self' && !this.inv.hidden) {
      const gold = this.inv.querySelector('.bag-gold');
      if (gold) gold.textContent = String(this.selfStatus.player.gold ?? 0);
    }
    if (!this.petBox.hidden && from !== this.viewing && (kind === 'K' || kind === 'P')) this.renderMembers();
    if (from !== this.viewing) {
      if (from === 'self' && kind === 'P') this.renderBar();
      if (kind === 'P' && !this.memberBar.hidden) this.renderMembers();
      return;
    }
    if (['I','K','W','DISH','REFINE'].includes(kind)) this.craft?.refresh();
    if (kind === 'P' && !this.memberBar.hidden) this.renderMembers();
    if (kind === 'S' || kind === 'R' || kind === 'P' || kind === 'C') this.onProfessionUpdate(this.status);
    if (kind === 'P') { this.afterEquip(); this.renderBar(); if (!this.charBox.hidden) this.renderChar(); if (!this.petBox.hidden) this.renderPets(); }
    if ((kind === 'C' || kind === 'R') && !this.charBox.hidden) this.renderChar();
    if (kind === 'W' && !this.petBox.hidden) this.renderPets();
    if (kind === 'K' && this.gearPet !== null) { this.invSel = -1; this.equipNote = ''; }
    if ((kind === 'I' || kind === 'J' || (kind === 'K' && this.gearPet !== null)) && !this.inv.hidden) this.renderInventory();
    if (kind === 'K' && !this.petBox.hidden) this.renderPets();
  }

  private renderBar() {
    const p = this.selfStatus.player;
    if (p.maxHp == null) return;
    this.bar.replaceChildren();
    this.bar.append(
      // 血、气、经验原版只在人物状态窗里写数字，这里不再画条
      el('b', '', `${p.name ?? ''}  Lv${p.level}`),
      el('span', 'gold', `石币 ${p.gold}`),
    );
    const btns = el('span', 'btns');
    const b1 = el('button', '', '道具(I)'); b1.onclick = () => this.toggle(this.inv);
    const b2 = el('button', '', '宠物(P)'); b2.onclick = () => this.toggle(this.petBox);
    const pts = this.selfStatus.skillUpPoints;
    const b3 = el('button', pts > 0 ? 'hot' : '', pts > 0 ? `人物(C) +${pts}` : '人物(C)'); b3.onclick = () => this.toggle(this.charBox);
    btns.append(b3, b1, b2);
    for (const x of this.extraButtons) { const b = el('button', '', x.label()); b.onclick = () => x.click(); btns.append(b); }
    this.bar.append(btns);
  }

  /** 道具窗选中的格子、背包第几页 */
  private invSel = -1;
  private lastItemClick?: { item: Item; at: number; x: number; y: number };
  private invPage = 0;
  private gearPet: number | null = null;
  private renderInventory() {
    if (document.documentElement.classList.contains('skin') && meta(26455)) return this.renderInvSkin();
    const box = this.inv;
    box.replaceChildren(el('div', 'title', '道具'), this.closeBtn(this.inv));
    const detail = el('div', 'detail');
    const grid = el('div', 'grid');
    const items = this.status.items;
    for (const slot of sortedSlots(items)) {
      const it = items[slot];
      const cell = el('div', 'cell');
      cell.dataset.slot = String(slot);
      if (it) {
        cell.append(iconImg(it.gfx), el('span', 'name', it.name + (it.pile > 1 ? ` ×${it.pile}` : '')));
        cell.draggable = true;
        cell.ondragstart = e => this.dragItem(e, cell, it);
        cell.onclick = () => this.showDetail(detail, it);
      }
      grid.append(cell);
    }
    const eq = el('div', 'equip');
    for (let slot = 0; slot < EQUIP_SLOTS; slot++) {
      const it = items[slot];
      const heal = this.status.magics[slot];
      const s = el('span', (it ? 'on' : '') + (isFieldHealMagic(heal) ? ' has-heal' : ''), `${EQUIP_NAMES[slot]}：${it ? it.name : '—'}`);
      s.dataset.slot = String(slot);
      if (it) s.onclick = () => this.showDetail(detail, it);
      this.bindEquipDrop(s, slot, false);
      eq.append(s);
    }
    const p = this.status.player;
    const sum = el('div', 'eqsum', `现在：攻击 ${p.atk ?? '—'}　防御 ${p.def ?? '—'}　敏捷 ${p.quick ?? '—'}　魅力 ${p.charm ?? '—'}（已算上装备）`);
    const tools = el('div', 'bag-toolbar');
    tools.append(...this.craftButtons());
    if (!this.viewingCompanion) tools.append(this.bagActionButtons());
    const heals = fieldHealMagics(this.status.magics);
    if (heals.length) tools.append(this.healMagicButton(heals, '回复精灵', 'open-heal'));
    box.append(eq, sum, tools);
    if (this.equipNote) box.append(el('div', 'bonus', this.equipNote));
    box.append(grid, detail);
  }

  private suitPanel(it: Item) {
    const suit = setInfo(it.name, this.status.items);
    if (!suit) return;
    const panel = el('aside', 'sk-win suit-info');
    const active = suit.bonuses.some(b => b.active);
    const head = el('header', 'suit-head');
    head.append(el('b', 'suit-title', suit.title),
      el('span', active ? 'suit-count active' : 'suit-count', `${suit.count}/${suit.required}`));
    panel.append(head);
    for (const { part, gfx, equipped, owned, bonus, bonusActive } of suit.parts) {
      const row = el('div', equipped ? 'equipped' : owned ? 'owned' : 'missing');
      const icon = el('img');
      icon.alt = '';
      iconInfo(gfx).then(m => { if (m) icon.src = m.url; });
      row.append(icon, el('span', '', part));
      if (bonus) row.append(el('small', bonusActive ? 'suit-bonus active' : 'suit-bonus', bonus));
      panel.append(row);
    }
    return panel;
  }

  private showDetail(detail: HTMLDivElement, it: Item) {
    const items = this.status.items, p = this.status.player;
    const eqSlot = it.slot < EQUIP_SLOTS ? it.slot : equipSlotOf(it.type, items, this.status);
    const info: string[] = [];
    info.push(`种类：${isRefineBook(it) || isAppraisalBook(it) ? '技能书' : TYPE_NAMES[it.type] ?? `其他（${it.type}）`}${eqSlot >= 0 ? `，装在「${EQUIP_NAMES[eqSlot]}」` : ''}`);
    if (it.name2) info.push(`效果：${it.name2}`);
    if (it.level > 0) info.push(`${eqSlot >= 0 ? '装备' : '使用'}等级：${it.level} 级${(p.level ?? 0) < it.level ? `（你现在 ${p.level} 级，还不够）` : ''}`);
    if (eqSlot < 0 && FIELD_NAMES[it.field]) info.push(FIELD_NAMES[it.field]);
    if (it.durability) info.push(`耐久：${it.durability}`);
    if (it.pile > 1) info.push(`叠了 ${it.pile} 个`);
    detail.replaceChildren(el('b', '', itemLabel(it.name)), el('div', 'memo', it.memo || '（没有说明）'), el('div', 'facts', info.join('\n')));
    const suit = this.suitPanel(it);
    if (suit) detail.append(suit);
    if (this.equipNote) detail.append(el('div', 'bonus', this.equipNote));
    if (it.slot < EQUIP_SLOTS) {
      const off = el('button', '', '卸下');
      off.onclick = () => {
        let to = -1;
        for (let i = EQUIP_SLOTS; i < Math.max(items.length, EQUIP_SLOTS + 15); i++) if (!items[i]) { to = i; break; }
        if (to < 0) { this.equipNote = '道具栏满了，卸不下来'; this.renderInventory(); return; }
        this.beforeEquip(`卸下「${it.name}」`);
        this.onMoveItem(it.slot, to);
      };
      detail.append(off);
      const heal = this.status.magics[it.slot];
      if (isFieldHealMagic(heal)) {
        const cast = this.healMagicButton([heal], `用精灵（${heal.name} 耗气${heal.mp}）`, 'cast-heal');
        detail.append(cast);
      }
      return;
    }
    if (eqSlot >= 0) {
      const reason = equipBlockReason(it, this.status.prof.cls, p.level ?? 0);
      const cur = items[eqSlot];
      // 按钮上只写“装备”（固定字是图），装到哪、换下什么写在旁边
      const on = el('button', '', '装备');
      on.disabled = !!reason;
      on.onclick = () => { this.beforeEquip(`装上「${it.name}」`); this.onMoveItem(it.slot, eqSlot); };
      detail.append(on, el('span', 'sk-note', reason ? `　${reason}` : `　装到「${EQUIP_NAMES[eqSlot]}」${cur ? `，换下${cur.name}` : ''}`));
    } else {
      const tg = this.useTargets(it);
      if (tg) {
        // 原版 ITEM_TARGET_OTHER 这类道具（肉、药……）用之前要选对象（menu.cpp 14897：打开状态窗“使用对象”页）。12-11 老板：肉没法给宠物用
        detail.append(el('span', 'sk-note', '给谁用：'));
        for (const [label, t] of tg) { const b = el('button', '', label); b.onclick = () => this.onUseItem(it.slot, t); detail.append(b); }
        if (!tg.length) detail.append(el('span', 'sk-note', '身边没有能用的对象'));
      } else {
        const use = el('button', '', '使用');
        use.onclick = () => this.onUseItem(it.slot);
        detail.append(use);
      }
    }
  }

  /**
   * 道具窗照原版 7.0 版面（menu.cpp 道具窗 case 0，_ITEM_EQUIP_EXTRA + _NEW_ITEM_ + _PET_ITEM）：整张底图 26455（292×440）。
   * 上面左边 3×3 装备位（人形各部位），右边 Stone 牌下面的框写石币；中间背包 5×3 一页、三页（左边三个小页签）；
   * 下面木条写选中道具的名字和耐久度（等级不够名字变红），再下面写说明。原版单击拿起、拖到别处放下，双击使用/装备；
   * 这里单击选中（青色框，下面出说明），双击使用、装备或卸下。最底下一条写我们加的：装上会怎样、装完数值变化（老板定保留）。
   */
  private renderInvSkin() {
    const box = this.inv, items = this.status.items, p = this.status.player;
    box.classList.add('sk-full');
    box.replaceChildren();
    const pos = (e: HTMLElement, x: number, y: number, w?: number, h?: number) => {
      e.style.left = `calc(var(--u) * ${x})`; e.style.top = `calc(var(--u) * ${y})`;
      if (w != null) e.style.width = `calc(var(--u) * ${w})`;
      if (h != null) e.style.height = `calc(var(--u) * ${h})`;
      return e;
    };
    const txt = (v: unknown, x: number, y: number, w: number, align = 'left', color = '') => {
      const t = pos(el('span', 'sv', v == null ? '' : String(v)), x, y, w);
      t.style.textAlign = align; if (color) t.style.color = color;
      box.append(t);
      return t;
    };
    const bagSlots = Math.max(items.length - EQUIP_SLOTS, BAG_PAGE);
    const pages = Math.max(1, Math.min(3, Math.ceil(bagSlots / BAG_PAGE)));
    if (this.invPage >= pages) this.invPage = 0;
    const order = sortedSlots(items, pages * BAG_PAGE);
    const petPage = this.gearPet !== null;
    const slots = petPage ? this.status.pets.flatMap((pet, i) => pet ? [i] : []) : [];
    const index = Math.max(0, slots.indexOf(this.gearPet ?? -1));
    if (petPage) this.gearPet = slots[index] ?? -1;
    const gear = this.gearPet === null ? [] : this.status.petGear[this.gearPet] ?? [];
    const pet = this.gearPet === null ? null : this.status.pets[this.gearPet];
    const mask = petSlotMask(pet?.petId);
    const foot = petFoot(pet?.petId);
    const gearNames = ['头套', '翅膀防具', '牙套', '胸甲', '背甲', '爪套', FOOT_GEAR[foot]];
    const blocked = (it: Item) => {
      if (!petPage) return '请切换到宠物装备';
      if (!pet) return '没有携带宠物';
      if (p.ridePetNo === this.gearPet) return '请先下骑再穿脱宠装';
      if (this.status.petState[this.gearPet!] === 4) return '送信中的宠物不能穿脱装备';
      if (it.slot < EQUIP_SLOTS) return '';
      if (!(mask & (1 << petGearSlot(it)))) return '该宠物不能穿戴这件装备';
      if (petGearSlot(it) === 6 && ((it.flags >> 9) & 3) !== foot) return '这只宠物适用' + FOOT_GEAR[foot];
      if (pet.ai < 100) return '宠物驯服度达到 100 才能穿戴';
      return pet.level < it.level ? `宠物达到 ${it.level} 级才能穿戴` : '';
    };
    const cell = (slot: number, cx: number, cy: number) => {
      const worn = petPage && slot < EQUIP_SLOTS;
      const it = worn ? gear[slot] : items[slot];
      const c = pos(el('div', 'sk-cell'), cx - 24, cy - 24, 48, 47);
      c.dataset.slot = String(slot);
      const heal = !petPage && slot < EQUIP_SLOTS ? this.status.magics[slot] : null;
      if (isFieldHealMagic(heal)) c.classList.add('has-heal');
      if (slot < EQUIP_SLOTS) this.bindEquipDrop(c, slot, petPage, blocked);
      if (it) {
        iconInfo(it.gfx).then((m) => {
          if (!m) return;
          const im = document.createElement('img'); im.src = m.url; im.alt = ''; im.draggable = false;
          pos(im, 24 + m.ox, 24 + m.oy, m.w, m.h);
          c.prepend(im);
        });
        if (it.pile > 1) c.append(pos(el('span', 'sv pile', String(it.pile)), 34, 18, 20));
        c.title = isFieldHealMagic(heal) ? `${itemLabel(it.name)} · ${heal.name}（耗气 ${heal.mp}）` : itemLabel(it.name);
        if (slot >= EQUIP_SLOTS) {
          c.draggable = true;
          c.ondragstart = e => this.dragItem(e, c, it);
          c.oncontextmenu = e => {
            e.preventDefault();
            e.stopPropagation();
            this.confirmDrop(it, e, true);
          };
          c.title += it.pile > 1 ? ' · 右键拆分或整格丢弃' : ' · 右键丢弃';
        }
        const petItem = worn || petGearSlot(it) >= 0;
        c.onclick = e => {
          // 道具数据刷新会重建格子，跨节点的双击仍按原有时间和距离判断。
          const last = this.lastItemClick;
          this.lastItemClick = undefined;
          if (!petItem) {
            if (last?.item === it && this.invSel === slot && e.timeStamp - last.at <= 450 &&
                Math.hypot(e.clientX - last.x, e.clientY - last.y) <= 12) {
              this.lastXY = [e.clientX, e.clientY];
              this.invAct(it);
              return;
            }
            this.lastItemClick = { item: it, at: e.timeStamp, x: e.clientX, y: e.clientY };
          }
          if (petItem && this.invSel === slot && this.gearPet !== null && !blocked(it)) {
            this.invSel = -1;
            this.onMovePetItem(this.gearPet, slot);
          } else {
            this.invSel = slot;
          }
          this.equipNote = '';
          box.querySelector('.sk-cell.sel')?.classList.remove('sel');
          if (this.invSel === slot) c.classList.add('sel');
          renderDetail();
        };
      }
      if (slot === this.invSel) c.classList.add('sel');
      box.append(c);
    };
    box.classList.toggle('pet-gear', petPage);
    for (const isPet of [false, true]) {
      const tab = pos(el('button', 'gear-tab noskin'), 0, isPet ? 93 : 14, undefined, isPet ? 61 : 79);
      tab.title = isPet ? '宠物装备' : '人物装备';
      tab.setAttribute('aria-label', tab.title);
      tab.setAttribute('aria-pressed', String(isPet === petPage));
      tab.onclick = () => {
        if (isPet === petPage) return;
        this.gearPet = isPet ? 0 : null;
        this.invSel = -1; this.equipNote = ''; this.renderInventory();
      };
      box.append(tab);
    }
    let gearHint = '';
    if (petPage) {
      PET_SLOTS.forEach(([name, x, y, g], bit) => {
        if (gear[bit]) { cell(bit, x, y); return; }
        const available = !!(mask & (1 << bit));
        const icon = document.createElement('img');
        pos(icon, x - 24, y - 23, 48, 45);
        icon.className = 'sk-hit'; icon.draggable = false;
        icon.src = uiUrl(available ? g : g + 7);
        icon.alt = name; icon.title = name + (available ? '部' : '部未开放');
        this.bindEquipDrop(icon, bit, true, blocked);
        icon.onclick = () => {
          this.invSel = -1;
          this.equipNote = !pet ? '没有携带宠物' : !mask ? '该宠物的装备部位尚未确认' :
            available ? '可加工合成' + gearNames[bit] + '，选中后再点一次穿戴' : '这只宠物不能装备' + name + '部道具';
          this.renderInventory();
        };
        box.append(icon);
      });
      txt(pet ? petLabel(pet) : '没有携带宠物', 170, 16, 104, 'center');
      if (pet) {
        [pet.maxHp, pet.atk, pet.def, pet.quick].forEach((v, i) => txt(v, 239, 39 + 24 * i, 34, 'right'));
        gearHint = mask ? '脚部适用' + FOOT_GEAR[foot] + '，点选宠装查看详情' : '该宠物的装备部位尚未确认';
      }
      if (slots.length > 1) for (const step of [-1, 1]) {
        const prev = step < 0;
        box.append(imgButton(prev ? 26047 : 26048, null, prev ? 209 : 257, 142, 'abs',
          prev ? '上一只宠物' : '下一只宠物', '', () => {
            this.gearPet = slots[(index + step + slots.length) % slots.length];
            this.invSel = -1; this.equipNote = ''; this.renderInventory();
          }));
      }
    } else {
      for (let i = 0; i < EQUIP_SLOTS; i++) cell(i, EQUIP_XY[i][0], EQUIP_XY[i][1]);
      box.append(...this.craftButtons());
      txt(this.selfStatus.player.gold ?? 0, 198, 88, 74, 'right').classList.add('bag-gold');
    }
    for (let k = 0; k < BAG_PAGE; k++) {
      const slot = order[this.invPage * BAG_PAGE + k];
      cell(slot, BAG_X0 + (k % 5) * BAG_DX, BAG_Y0 + Math.floor(k / 5) * BAG_DY);
    }
    // 背包页签（原版 _NEW_ITEM_ 三页，画在背包左边）：木牌与背包各行居中对齐
    if (pages > 1) for (let i = 0; i < pages; i++) {
      const t = pos(el('button', 'sk-page' + (i === this.invPage ? ' on' : ''), String(i + 1)), 2, BAG_Y0 + i * BAG_DY - 22, 26, 44);
      t.onclick = () => { this.invPage = i; this.invSel = -1; this.equipNote = ''; this.renderInventory(); };
      box.append(t);
    }
    // 堆叠与清理分两个独立木牌按钮，摆在石币下方空框；看伙伴时不出
    if (!petPage && !this.viewingCompanion) box.append(this.bagActionButtons());
    // 最底下一条：原版右边是關閉钮（mx+60, y+422），左边那个“叠加”钮是私服加的（55246，高清包没有），不做
    box.append(imgButton(26042, null, 214, 421, 'abs', '关闭', '关闭道具窗', () => this.toggle(this.inv)));
    // 单击只更新说明和操作按钮，保留格子、图标和拖放事件。换页或收到道具包仍整窗刷新。
    const fixed = box.childElementCount;
    const renderDetail = () => {
      while (box.childElementCount > fixed) box.lastElementChild!.remove();
      const worn = petPage && this.invSel >= 0 && this.invSel < EQUIP_SLOTS;
      const it = worn ? gear[this.invSel] : items[this.invSel];
      if (it) {
        const level = this.gearPet !== null && (worn || petGearSlot(it) >= 0) ? this.status.pets[this.gearPet]?.level : p.level;
        const low = (level ?? 0) < it.level;
        const head = pos(el('div', 'sv item-head'), 35, 330, 233);
        const label = itemLabel(it.name);
        const nameEl = el('span', 'item-name', label);
        nameEl.title = label;
        nameEl.style.color = hasSet(it.name) ? '#70ff58' : low ? FONT_PAL[6] : FONT_PAL[it.color] ?? '#fff';
        head.append(nameEl);
        if (it.durability) {
          const durEl = el('span', 'item-dur', `耐久度(${it.durability})`);
          durEl.style.color = low ? FONT_PAL[6] : FONT_PAL[it.color] ?? '#fff';
          head.append(durEl);
        }
        box.append(head);
        const text = petGearSlot(it) >= 0 ? it.memo.replace('HP', '血').replace('ATK', '攻').replace('DEF', '防').replace('SPD', '敏') : it.memo;
        const memo = pos(el('div', 'sv memo', text || ''), 35, 357, 238, 34);
        box.append(memo);
        const suit = this.suitPanel(it);
        if (suit) {
          const toggle = pos(el('button', 'noskin suit-toggle', '套装属性'), 191, 109, 82, 24);
          const close = el('button', 'noskin suit-close', '×');
          close.setAttribute('aria-label', '收起套装');
          toggle.onclick = () => suit.classList.add('expanded');
          close.onclick = () => suit.classList.remove('expanded');
          suit.prepend(close);
          box.append(toggle, suit);
        }
      }
      // 最底下一条（我们加的）：装备对比结果，或者选中道具双击会做什么
      const selHeal = !petPage && it && it.slot < EQUIP_SLOTS && isFieldHealMagic(this.status.magics[it.slot]) ? this.status.magics[it.slot]! : null;
      const heals = !petPage ? fieldHealMagics(this.status.magics) : [];
      let hint = this.equipNote;
      if (!hint && it) {
        const eqSlot = it.slot < EQUIP_SLOTS ? it.slot : equipSlotOf(it.type, items, this.status);
        if (worn || petGearSlot(it) >= 0) hint = blocked(it) || (worn ? '再点一次卸下' : '再点一次给当前宠物穿戴');
        else if (it.type >= 31 && it.type <= 37) hint = '这件宠装暂未开放穿戴';
        else if (it.slot < EQUIP_SLOTS) hint = selHeal ? `双击卸下；可点「用精灵」施放「${selHeal.name}」（耗气 ${selHeal.mp}）` : '双击卸下';
        else if (eqSlot >= 0) hint = equipBlockReason(it, this.status.prof.cls, p.level ?? 0) || `双击或拖到穿戴栏装到「${EQUIP_NAMES[eqSlot]}」${items[eqSlot] ? `，换下${items[eqSlot]!.name}` : ''}`;
        // 12-17 实测：签、来吉卡这类是拿去给 NPC 的，双击没反应，别写「双击使用」
        else if (it.name === '阿斯玛鲁矿石') hint = this.mineComplete() ? '采掘权任务已完成，余矿可清理' : '采掘权任务用，先保留';
        else if (/长毛象签|来吉卡/.test(it.name)) hint = '不能直接用，拿去找对应的 NPC';
        else if (isRefineBook(it)) hint = '双击选择有空技能格的宠物学习精炼';
        else if (isAppraisalBook(it)) hint = '双击学习鉴定';
        else hint = this.useTargets(it) ? '双击选给谁用（自己、宠物、队友）' : `双击使用（${FIELD_NAMES[it.field] ?? ''}）`;
      }
      txt(hint || gearHint, 35, 391, 238, 'left').classList.add('hint');
      if (it && !worn) {
        this.transferBtn(box, 'item', it.slot, it.name);
        if (selHeal) {
          const cast = this.healMagicButton([selHeal], '用精灵', 'cast-heal');
          cast.classList.add('bag-heal-slot');
          box.append(cast);
        } else {
          this.dropItemBtn(box, it.slot, it.name);
        }
      } else if (!petPage && heals.length) {
        const openHeal = this.healMagicButton(heals, '回复精灵', 'open-heal');
        openHeal.classList.add('bag-heal-bar');
        box.append(openHeal);
      }
    };
    renderDetail();
  }
  onPass: (from: string, to: string, kind: 'item' | 'pet', slot: number) => void = () => {};
  previewRiders: (source: number, slot: number, done: (mask: number) => void) => void = () => {};

  /** 宠物始终显示接收人和骑乘资格。道具只有一名接收人时直接交给他。 */
  private transferBtn(box: HTMLElement, kind: 'item' | 'pet', slot: number, name: string) {
    if (slot < 0) return;
    const from = this.viewing;
    const others = this.members().filter(m => m.id !== from);
    if (!others.length) return;
    const comp = this.viewingCompanion;
    const label = '给伙伴', g = 99110;
    // imgButton 以中心定位，宠物技能用的是左上角坐标。
    const [bx, by] = kind === 'item' ? [62, 421] : [47, PET_ACTION_Y - (meta(g)?.oy ?? 0)];
    const b = imgButton(g, null, bx, by, 'abs', label, '', () => {}) as HTMLButtonElement;
    b.classList.add('sk-transfer', `sk-transfer-${kind}`);
    b.title = `转交「${name}」`;
    if (kind === 'pet' && !comp && this.status.player.ridePetNo === slot) {
      b.disabled = true; b.title = '骑着的宠物不能给，先下来';
    }
    b.onclick = (e) => {
      e.stopPropagation();
      if (b.disabled) return;
      const current = () => kind === 'pet' ? this.status.pets[slot] : this.status.items[slot];
      const selected = current();
      const give = (to: string) => {
        if (!selected || from !== this.viewing || current() !== selected) return showBottomLine('已变化，请重新选择。');
        if (!comp) return kind === 'item' ? this.onGiveItem(slot, to) : this.onGivePet(slot, to);
        if (to === 'self') return kind === 'item' ? this.onTakeItem(from, slot) : this.onTakePet(from, slot);
        this.onPass(from, to, kind, slot);
      };
      if (kind === 'item' && others.length === 1) { give(others[0].id); return; }
      this.lastXY = [e.clientX, e.clientY];
      const pop = this.popPick(`「${name}」给谁？`, others.map(m => [m.id === 'self' ? '主角' : m.name, () => give(m.id)]));
      if (kind !== 'pet') return;
      // 先按原版骑乘图标出造型匹配者，队伍尚未同步时也能看见。实心勾只由服务端确认。
      const buttons = pop.querySelectorAll('button');
      const gfx = this.status.pets[slot]?.gfx;
      buttons.forEach((button, i) => {
        const m = others[i];
        const base = (m.id === 'self' ? this.selfStatus : this.statusOf(m.id))?.player.baseGraNo;
        if (!base || !RIDES.some(([, rider, mount]) => rider === base && mount === gfx)) return;
        button.append(el('span', 'sk-can-ride pending'));
        button.setAttribute('aria-label', button.textContent + '，造型匹配');
        button.title = '造型匹配，尚未确认能骑';
      });
      const seat = (id: string, charName?: string) => id === 'self' ? 0 : this.selfStatus.party.findIndex(p => p && p.name === charName);
      const source = seat(from, this.status.player.name);
      if (source < 0) return;
      const seats = others.map(m => seat(m.id, m.charName));
      this.previewRiders(source, slot, mask => {
        if (!pop.isConnected || current() !== selected || source !== seat(from, this.status.player.name)) return;
        buttons.forEach((button, i) => {
          const n = seats[i], m = others[i];
          if (n < 0 || !(mask & (1 << n)) || n !== seat(m.id, m.charName)) return;
          const mark = button.querySelector('.sk-can-ride');
          if (mark) mark.classList.remove('pending');
          else button.append(el('span', 'sk-can-ride'));
          button.setAttribute('aria-label', button.textContent + '，可骑');
          button.title = '符合骑乘条件，已有坐骑时需先下骑';
        });
      });
    };
    box.append(b);
  }
  /** 伙伴的宠物转生（12-17 老板）：看伙伴的宠物时，80 级以上、转过不到两次的出这颗钮，与更改姓名同排 */
  private compPetTransBtn(box: HTMLElement, slot: number, pet: { level: number; transmigration?: number; name: string; freeName: string; gfx: number }) {
    if (pet.level < 80 || (pet.transmigration ?? 0) > 1) return;   // 一转、二转都行（二转要老板领过第二只玛蕾菲雅，服务端查）
    const name = petLabel(pet);
    const b = imgButton(99116, null, 200, 69, 'abs', '宠物转生', '', () => {}) as HTMLButtonElement;
    b.classList.add('sk-trans-pet');
    b.title = `和伙伴一起打赢地下20楼守卫，到精灵王身边为「${name}」转生，免交玛蕾菲雅`;
    b.onclick = (e) => {
      e.stopPropagation();
      this.lastXY = [e.clientX, e.clientY];
      const member = this.viewing;
      const hint = this.companionPetTransHint(member);
      if (hint) {
        this.popPick(hint, [['知道了', () => {}]]);
        return;
      }
      this.popPick(`让「${name}」${(pet.transmigration ?? 0) ? '二转' : '转生'}？（变 1 级，满加成，免交玛蕾菲雅）`, [['转生', () => this.onCompanionPetTrans(member, slot)], ['算了', () => {}]]);
    };
    box.append(b);
  }

  private dropPetBtn(box: HTMLElement, slot: number, name: string) {
    const member = this.viewing, status = this.status, pet = status.pets[slot];
    // 与给伙伴、宠物技能同排，避开右上角状态钮。
    const b = imgButton(99114, null, 116, PET_ACTION_Y - (meta(99114)?.oy ?? 0), 'abs', '丢宠物', '', () => {});
    b.classList.add('sk-drop-pet');
    b.title = `把「${name}」丢在脚下（丢了别人也能捡）`;
    const state = this.petStateOf(slot), template = pet?.petId;
    const owner = this.members().find(m => m.id === member)?.name;
    const action = state === 'ride' ? '先下骑，再把' : state === 'battle' ? '先收回出战宠，再把' : '把';
    if (member === 'self' && state === 'ride') { b.disabled = true; b.title = '骑着的宠物不能丢，先下来'; }
    else if (member === 'self' && state === 'battle') { b.disabled = true; b.title = '出战的宠物不能丢，先换下来'; }
    b.onclick = (e) => {
      e.stopPropagation();
      if (b.disabled) return;
      if (this.inBattle()) return showBottomLine('战斗结束后才能丢宠物');
      if (state === 'mail') return showBottomLine('请先取消宠物的邮件状态');
      this.lastXY = [e.clientX, e.clientY];
      const who = member === 'self' ? '' : (owner || '伙伴') + '的';
      this.popPick(`${action}${who}「${name}」Lv${pet?.level} 丢在地上？`, [['丢掉', () => {
        if (member !== this.viewing || status !== this.status || this.petNo !== slot || this.inBattle()) return;
        if (member !== 'self' && (this.statusOf(member) !== status || !this.members().some(m => m.id === member))) return;
        if (!pet || status.pets[slot] !== pet || pet.petId !== template || petLabel(pet) !== name || this.petStateOf(slot) !== state)
          return showBottomLine('宠物状态已变化，请重新选择');
        if (state === 'ride') this.onRide(-1);
        if (state === 'battle') this.onSelectPet(-1);
        if (member !== 'self' && state !== 'rest') this.onPetState(slot, 0);
        this.onDropPet(member, slot);
      }], ['算了', () => {}]]);
    };
    box.append(b);
  }
  /** 道具窗的「丢弃」：丢在附近（原版把道具拖出窗口丢），先问一句；装备着的先卸下才能丢 */
  private dropItemBtn(box: HTMLElement, slot: number, name: string) {
    const b = imgButton(99111, null, 136, 421, 'abs', '丢弃', '', () => {}) as HTMLButtonElement;
    const item = this.status.items[slot];
    const vanish = vanishesOnDrop(name);
    b.title = vanish ? '丢弃后会消失' : `把「${name}」丢在附近（丢了别人也能捡）`;
    if (slot < EQUIP_SLOTS) { b.disabled = true; b.title = '装备着的先双击卸下才能丢'; }
    b.onclick = (e) => {
      e.stopPropagation();
      if (b.disabled) return;
      if (item) this.confirmDrop(item, e);
    };
    box.append(b);
  }
  isGroundDrop: (e: DragEvent) => boolean = () => false;
  private draggingItem: { owner: StatusStore; slot: number; item: Item } | null = null;
  private clearEquipDropHints() {
    this.inv.querySelectorAll('.drop-ok, .drop-over').forEach(node => node.classList.remove('drop-ok', 'drop-over'));
  }
  private dragItem(e: DragEvent, cell: HTMLElement, item: Item) {
    if (!e.dataTransfer || e.button !== 0) { e.preventDefault(); return; }
    this.lastItemClick = undefined;
    this.draggingItem = { owner: this.status, slot: item.slot, item };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-bag-slot', String(item.slot));
    if (this.gearPet === null) {
      const target = equipSlotOf(item.type, this.status.items, this.status);
      if (target >= 0 && !equipBlockReason(item, this.status.prof.cls, this.status.player.level ?? 0)) {
        this.inv.querySelectorAll<HTMLElement>('[data-slot]').forEach(node => {
          const s = Number(node.dataset.slot);
          if (s >= 0 && s < EQUIP_SLOTS && (s === target || (item.type >= 8 && item.type <= 15 && (s === 3 || s === 4)))) {
            node.classList.add('drop-ok');
          }
        });
      }
    }
    const drag = new AbortController();
    const { signal } = drag;
    const cleanup = () => {
      drag.abort();
      this.memberBar.querySelectorAll('.drop-over').forEach(b => b.classList.remove('drop-over'));
      this.draggingItem = null;
      this.clearEquipDropHints();
    };
    cell.addEventListener('dragend', cleanup, { signal });
    window.addEventListener('dragover', ev => {
      if (ev.defaultPrevented || this.inv.contains(ev.target as Node)) return;
      if (this.isGroundDrop(ev)) ev.preventDefault();
    }, { signal });
    window.addEventListener('drop', ev => {
      const inInv = this.inv.contains(ev.target as Node);
      cleanup();
      if (ev.defaultPrevented || inInv || !cell.isConnected || !this.isGroundDrop(ev)) return;
      ev.preventDefault();
      this.confirmDrop(item, ev);
    }, { signal });
  }
  private bindEquipDrop(targetEl: HTMLElement, targetSlot: number, petPage: boolean, blocked?: (it: Item) => string) {
    const canAccept = () => {
      const drag = this.draggingItem;
      if (!drag || !this.inventoryOpen || this.status !== drag.owner || drag.owner.items[drag.slot] !== drag.item) return null;
      return drag;
    };
    targetEl.ondragover = e => {
      const drag = canAccept();
      if (!drag) return;
      if (petPage) {
        if (petGearSlot(drag.item) !== targetSlot) return;
      } else if (resolveEquipDropSlot(drag.item, targetSlot, this.status.items, this.status) < 0) {
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      targetEl.classList.add('drop-over');
    };
    targetEl.ondragleave = () => targetEl.classList.remove('drop-over');
    targetEl.ondrop = e => {
      const drag = canAccept();
      e.preventDefault();
      e.stopPropagation();
      this.draggingItem = null;
      this.clearEquipDropHints();
      if (!drag) return;
      if (petPage) {
        if (petGearSlot(drag.item) < 0) {
          this.equipNote = '这件道具不是宠物装备';
          this.renderInventory();
          return;
        }
        const reason = blocked?.(drag.item) ?? '';
        if (reason) {
          this.equipNote = reason;
          this.renderInventory();
          return;
        }
        if (this.gearPet !== null) {
          this.invSel = -1;
          this.onMovePetItem(this.gearPet, drag.slot);
        }
        return;
      }
      const toSlot = resolveEquipDropSlot(drag.item, targetSlot, this.status.items, this.status);
      if (toSlot < 0) {
        this.equipNote = '这件道具不能穿戴';
        this.renderInventory();
        return;
      }
      const reason = equipBlockReason(drag.item, this.status.prof.cls, this.status.player.level ?? 0);
      if (reason) {
        this.equipNote = reason;
        this.renderInventory();
        return;
      }
      this.beforeEquip(`装上「${drag.item.name}」`);
      this.onMoveItem(drag.slot, toSlot);
    };
  }
  private confirmDrop(item: Item, e: MouseEvent, stack = false) {
    const owner = this.status, { slot, name } = item;
    const valid = () => this.inventoryOpen && slot >= EQUIP_SLOTS && this.status === owner && owner.items[slot] === item;
    if (!valid()) return;
    this.lastXY = [e.clientX, e.clientY];
    if (['宝箱钥匙','黄金图腾像','古老的勾玉','传说的竖琴','金砂','透明的水晶'].includes(name)) return showBottomLine('沉船寻宝物品已保护，请用于开箱或交给凯拉斯。');
    if (name === '海贼王之钥·装备' || name === '海贼王之钥·宠技') return showBottomLine('沉船宝箱钥匙已保护，不能丢弃。');
    if (stack && item.pile > 1) {
      const n = item.pile;
      const current = () => valid() && item.pile === n;
      this.popPick(`「${name}」×${n}`, [
        ['拆分', () => {
          if (!current()) return;
          const qty = el('input', 'noskin');
          qty.type = 'number'; qty.min = '1'; qty.max = String(n - 1);
          qty.value = String(Math.floor(n / 2));
          qty.style.cssText = 'width:7em;font:inherit;text-align:center;align-self:center';
          const pop = this.popPick(`拆出几个？（1 至 ${n - 1}）`, [
            ['确定拆分', () => {
              const amount = qty.valueAsNumber;
              if (!Number.isInteger(amount) || amount < 1 || amount >= n) return showBottomLine('拆分数量不正确');
              if (current()) this.onBagStack(item, owner, amount);
            }], ['取消', () => {}],
          ], qty);
          pop.dataset.split = '1';
          qty.focus(); qty.select();
        }],
        ['整格丢弃', () => {
          if (!current()) return;
          const pop = this.popPick(`丢弃全部 ${n} 个「${name}」？其他人也能捡走。`, [
            ['取消', () => {}],
            [`确认丢弃 ×${n}`, () => { if (current()) this.onBagStack(item, owner, 0); }],
          ]);
          pop.dataset.dropConfirm = '1';
        }],
        ['取消', () => {}],
      ]);
      return;
    }
    const question = vanishesOnDrop(name) ? `丢弃 1 个「${name}」？丢弃后会消失。` : `把「${name}」丢在附近？`;
    const pop = this.popPick(question, [['丢掉', () => {
      if (valid()) this.onDropItem(slot, owner);
    }], ['算了', () => {}]]);
    pop.dataset.dropConfirm = '1';
  }
  onDropItem: (slot: number, owner: StatusStore) => void = () => {};
  onBagStack: (item: Item, owner: StatusStore, count: number) => void = () => {};
  onCleanBag: () => void = () => {};
  /** 鼠标旁边弹一列名字选（跟选道具使用对象同一种小窗） */
  private popPick(title: string, opts: [string, () => void][], input?: HTMLInputElement) {
    this.closePopup();
    const pop = document.createElement('div');
    pop.className = 'sk-win sk-targetpop';
    const h = document.createElement('div'); h.className = 'title'; h.textContent = title; pop.append(h);
    if (input) pop.append(input);
    const close = () => this.closePopup();
    for (const [label, fn] of opts) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.onclick = () => { close(); fn(); };
      pop.append(b);
    }
    const [x, y] = this.lastXY;
    // 先放进页面量出真实大小再摆，免得贴着屏幕下边被切掉（12-16 老板：给伙伴的窗看不全）
    pop.style.left = '0px'; pop.style.top = '0px';
    document.body.append(pop);
    const r = pop.getBoundingClientRect();
    pop.style.left = `${Math.max(4, Math.min(x + 8, innerWidth - r.width - 4))}px`;
    pop.style.top = `${popTop(y, r.height)}px`;
    this.mountPopup(pop);
    return pop;
  }

  /** 双击道具：装备位上的卸下，能装的装上，其他的使用 */
  private invAct(it: Item) {
    if (it.type >= 31 && it.type <= 37) return;
    const items = this.status.items;
    if (it.slot < EQUIP_SLOTS) {
      let to = -1;
      for (let i = EQUIP_SLOTS; i < Math.max(items.length, EQUIP_SLOTS + BAG_PAGE); i++) if (!items[i]) { to = i; break; }
      if (to < 0) { this.equipNote = '道具栏满了，卸不下来'; this.renderInventory(); return; }
      this.beforeEquip(`卸下「${it.name}」`);
      this.onMoveItem(it.slot, to);
      return;
    }
    const eqSlot = equipSlotOf(it.type, items, this.status);
    if (eqSlot >= 0) {
      const reason = equipBlockReason(it, this.status.prof.cls, this.status.player.level ?? 0);
      if (reason) { this.equipNote = reason; this.renderInventory(); return; }
      this.beforeEquip(`装上「${it.name}」`);
      this.onMoveItem(it.slot, eqSlot);
      return;
    }
    if (this.useTargets(it)) { this.invSel = it.slot; this.pickTarget(it); return; }
    this.onUseItem(it.slot);
  }
  private lastXY: [number, number] = [0, 0];
  mineComplete = () => false;
  onPileBag = () => {};
  private dismissTarget?: () => void;
  private refreshBag?: () => void;
  private mountPopup(pop: HTMLDivElement) {
    const outside = (e: PointerEvent) => {
      if (pop.contains(e.target as Node)) return;
      if (pop.dataset.dropConfirm && e.target instanceof HTMLCanvasElement) e.stopPropagation();
      this.closePopup();
    };
    pop.dataset.popup = '1';
    pop.addEventListener('dismiss', () => this.closePopup());
    window.addEventListener('pointerdown', outside, true);
    this.dismissTarget = () => {
      window.removeEventListener('pointerdown', outside, true);
      pop.remove();
    };
  }
  private closePopup() {
    this.dismissTarget?.();
    this.dismissTarget = this.refreshBag = undefined;
    document.querySelector('.sk-cleanpop')?.remove();
  }

  private showBags() {
    this.closePopup();
    const pop = el('div', 'sk-win sk-targetpop team-bags');
    const query = el('input', 'noskin');
    query.placeholder = '查道具名、类别或伙伴名';
    const list = el('div', 'bag-list');
    const clear = el('button', 'sk-forceplain', '清理杂物…');
    clear.onclick = () => { this.closePopup(); this.onCleanBag(); };
    const back = el('button', 'sk-plain', '关闭');
    back.onclick = () => this.closePopup();
    const foot = el('div', 'sk-foot');
    foot.append(clear, back);
    pop.append(el('div', 'bag-title', '全队背包'), query, list, foot);
    this.refreshBag = () => {
      const sections = groups.map(g => el('section', '', g));
      for (const m of this.members()) {
        const st = m.id === 'self' ? this.selfStatus : this.statusOf(m.id);
        if (!st) continue;
        const who = m.id === 'self' ? '自己' : m.name;
        for (const slot of sortedSlots(st.items)) {
          const it = st.items[slot];
          if (!it) continue;
          const group = category(it);
          const label = itemLabel(it.name);
          if (!(groups[group] + label + who + m.name).includes(query.value.trim())) continue;
          const row = el('button', 'noskin');
          row.append(el('span', '', label + ' ×' + (it.pile || 1)), el('span', '', who));
          row.onclick = () => {
            if (st.items[slot] !== it) return;
            this.closePopup();
            this.setView(m.id);
            if (this.status !== st) return;
            this.invPage = Math.floor(sortedSlots(st.items).indexOf(slot) / BAG_PAGE);
            this.invSel = slot;
            this.renderInventory();
          };
          sections[group].append(row);
        }
      }
      list.replaceChildren(...sections.filter(s => s.childElementCount));
      if (!list.childElementCount) list.textContent = '没有找到道具';
    };
    query.oninput = this.refreshBag;
    document.body.append(pop);
    this.mountPopup(pop);
    this.refreshBag();
  }
  private woodBtn(label: string, action: string, title: string, onClick: (e: MouseEvent) => void) {
    const b = el('button', 'noskin bag-wood-btn', label);
    b.type = 'button';
    b.dataset.action = action;
    b.dataset.label = label;
    b.title = title;
    b.onclick = onClick;
    return b;
  }
  private bagActionButtons() {
    const wrap = el('div', 'bag-actions');
    const pile = this.woodBtn('堆叠', 'pile', '合并背包中可堆叠的同名道具', () => {
      this.closePopup();
      this.onPileBag();
      this.equipNote = '已合并可堆叠道具';
      showBottomLine('已合并可堆叠道具');
      if (!this.inv.hidden) this.renderInventory();
    });
    const clean = this.woodBtn('清理', 'clean', '勾选清理全队多余杂物（保留任务所需）', () => {
      this.closePopup();
      this.onCleanBag();
    });
    wrap.append(pile, clean);
    return wrap;
  }
  private healMagicButton(heals: Magic[], label: string, action: 'open-heal' | 'cast-heal') {
    const tip = heals.length === 1
      ? `非战斗施放「${heals[0].name}」（耗气 ${heals[0].mp}）`
      : `非战斗手动选择并施放回复精灵（${heals.length} 个可用）`;
    const b = this.woodBtn(label, action, tip, e => {
      e.stopPropagation();
      this.lastXY = [e.clientX, e.clientY];
      if (heals.length === 1) this.useFieldHealMagic(heals[0]);
      else this.pickHealMagic(heals);
    });
    b.classList.add('bag-heal-btn');
    return b;
  }
  private pickHealMagic(heals: Magic[]) {
    if (this.inBattle()) {
      this.equipNote = '战斗中请在战斗菜单使用精灵';
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    const mp = this.status.player.mp ?? 0;
    this.popPick('选择要施放的回复精灵', heals.map(m => [
      `${m.name}（耗气 ${m.mp}${mp < m.mp ? '，气不足' : ''}）`,
      () => this.useFieldHealMagic(m),
    ]));
  }
  private useFieldHealMagic(magic: Magic) {
    if (this.inBattle()) {
      this.equipNote = '战斗中请在战斗菜单使用精灵';
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    if (this.status.magics[magic.slot] !== magic || !isFieldHealMagic(magic)) {
      this.equipNote = '装备精灵已变化，请重新选择';
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    const mp = this.status.player.mp ?? 0;
    if (mp < magic.mp) {
      this.equipNote = `气力不足（需要 ${magic.mp}，当前 ${mp}）`;
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    if (!this.onUseMagic) {
      this.equipNote = '暂时无法使用精灵，请重新打开道具栏。';
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    if (magic.target === 0 || magic.target === 8) {
      this.castFieldHealMagic(magic, 0);
      return;
    }
    if (magic.target === 1 || magic.target === 6 || magic.target === 7) {
      this.pickMagicTarget(magic);
      return;
    }
    this.castFieldHealMagic(magic, 0);
  }
  private castFieldHealMagic(magic: Magic, target: number) {
    if (this.inBattle()) {
      this.equipNote = '战斗中请在战斗菜单使用精灵';
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    if (this.status.magics[magic.slot] !== magic || !isFieldHealMagic(magic)) {
      this.equipNote = '装备精灵已变化，请重新选择';
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    const mp = this.status.player.mp ?? 0;
    if (mp < magic.mp) {
      this.equipNote = `气力不足（需要 ${magic.mp}，当前 ${mp}）`;
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    if (!this.onUseMagic) {
      this.equipNote = '暂时无法使用精灵，请重新打开道具栏。';
      showBottomLine(this.equipNote);
      if (!this.inv.hidden) this.renderInventory();
      return;
    }
    this.onUseMagic(magic.slot, target);
  }
  // 道具和精灵共用选人窗，只有名单随队伍长度滚动。
  private mountTargets(title: string, list: HTMLElement) {
    const pop = el('div', 'sk-win sk-targetpop sk-targetgrid');
    const head = el('div', 'tg-head');
    const close = el('button', 'tg-close', '关闭');
    close.type = 'button';
    close.onclick = () => this.closePopup();
    head.append(el('div', 'title', title), close);
    pop.append(head, list);
    document.body.append(pop);
    this.mountPopup(pop);
  }
  private pickMagicTarget(magic: Magic) {
    this.closePopup();
    const list = el('div', 'tg-list');
    const close = () => this.closePopup();
    const btn = (label: string, sub: string, cls: string, fn: () => void) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = cls;
      b.append(document.createTextNode(label));
      if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
      b.onclick = () => { close(); fn(); };
      return b;
    };
    const hp = (p: { hp?: number; maxHp?: number } | undefined) => (p && p.maxHp ? `${p.hp ?? 0}/${p.maxHp}` : '');
    const row = (who: HTMLButtonElement | HTMLSpanElement, pets: HTMLButtonElement[]) => {
      const r = document.createElement('div'); r.className = 'tg-row';
      const ps = document.createElement('div'); ps.className = 'tg-pets'; ps.append(...pets);
      r.append(who, ps); list.append(r);
    };
    const withPets = magic.target !== 7;
    const me = this.status.player;
    let rows = 0;
    const myPets: HTMLButtonElement[] = [];
    if (withPets) this.status.pets.forEach((pet, i) => {
      if (pet && i < 5) myPets.push(btn(petLabel(pet), hp(pet), 'tg-pet', () => this.castFieldHealMagic(magic, i + 1)));
    });
    if (magic.target === 1 || myPets.length) {
      const who = magic.target === 1
        ? btn('自己', hp(me), 'tg-who', () => this.castFieldHealMagic(magic, 0))
        : Object.assign(document.createElement('span'), { className: 'tg-who off', textContent: '自己' });
      row(who, myPets); rows++;
    }
    const comps = this.members().filter(m => m.id !== 'self');
    this.status.party.forEach((m, i) => {
      if (!m || m.name === me.name) return;
      const comp = comps.find(c => (c.charName ?? c.name) === m.name || c.name === m.name);
      const pets: HTMLButtonElement[] = [];
      const st = comp ? this.statusOf(comp.id) : null;
      if (withPets && comp && st) st.pets.forEach((pet, j) => {
        if (pet && j < 5) pets.push(btn(petLabel(pet), hp(pet), 'tg-pet', () => this.castFieldHealMagic(magic, partyTarget(i, j))));
      });
      row(btn(comp?.name ?? m.name, m.maxHp ? `${m.hp}/${m.maxHp}` : '', 'tg-who', () => this.castFieldHealMagic(magic, partyTarget(i))), pets);
      rows++;
    });
    if (!rows) { const n = document.createElement('div'); n.textContent = '身边没有能用的对象'; list.append(n); }
    this.mountTargets(`「${magic.name}」给谁用？（耗气 ${magic.mp}）`, list);
  }
  private pickTarget(it: Item) {
    this.closePopup();
    const list = el('div', 'tg-list');
    const close = () => this.closePopup();
    const btn = (label: string, sub: string, cls: string, fn: () => void) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = cls;
      b.append(document.createTextNode(label));
      if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
      b.onclick = () => { close(); fn(); };
      return b;
    };
    const hp = (p: { hp?: number; maxHp?: number } | undefined) => (p && p.maxHp ? `${p.hp ?? 0}/${p.maxHp}` : '');
    const row = (who: HTMLButtonElement | HTMLSpanElement, pets: HTMLButtonElement[]) => {
      const r = document.createElement('div'); r.className = 'tg-row';
      const ps = document.createElement('div'); ps.className = 'tg-pets'; ps.append(...pets);
      r.append(who, ps); list.append(r);
    };
    const teaching = isRefineBook(it);
    const withPets = it.target !== 7;
    const me = this.status.player;
    let rows = 0;
    // 自己这一行
    const myPets: HTMLButtonElement[] = [];
    if (teaching) {
      for (const [name, target] of learners(this.status)) {
        const pet = this.status.pets[target - 1]!;
        myPets.push(btn(name, 'Lv' + pet.level, 'tg-pet', () => {
          if (this.status.items[it.slot] === it && this.status.pets[target - 1] === pet) this.onUseItem(it.slot, target);
        }));
      }
    } else if (withPets) this.status.pets.forEach((pet, i) => { if (pet && i < 5) myPets.push(btn(petLabel(pet), hp(pet), 'tg-pet', () => this.onUseItem(it.slot, i + 1))); });
    if ((!teaching && it.target === 1) || myPets.length) {
      const who = !teaching && it.target === 1 ? btn('自己', hp(me), 'tg-who', () => this.onUseItem(it.slot, 0)) : Object.assign(document.createElement('span'), { className: 'tg-who off', textContent: '自己' });
      row(who, myPets); rows++;
    }
    // 队友和宠物直接使用当前背包选中的道具
    const comps = this.members().filter((m) => m.id !== 'self');
    if (!teaching) this.status.party.forEach((m, i) => {
      if (!m || m.name === me.name) return;
      const comp = comps.find((c) => (c.charName ?? c.name) === m.name || c.name === m.name);
      const pets: HTMLButtonElement[] = [];
      const st = comp ? this.statusOf(comp.id) : null;
      if (withPets && comp && st) st.pets.forEach((pet, j) => { if (pet && j < 5) pets.push(btn(petLabel(pet), hp(pet), 'tg-pet', () => this.onUseItem(it.slot, partyTarget(i, j)))); });
      row(btn(comp?.name ?? m.name, m.maxHp ? `${m.hp}/${m.maxHp}` : '', 'tg-who', () => this.onUseItem(it.slot, partyTarget(i))), pets); rows++;
    });
    if (!rows) { const n = document.createElement('div'); n.textContent = teaching ? '需要未学精炼且有空技能格的随身宠物' : '身边没有能用的对象'; list.append(n); }
    this.mountTargets(`「${it.name}」给谁用？`, list);
  }
  /** 道具要选对象时列出能选的（原版 pc.h ITEM_TARGET_*：1 OTHER 自己/宠物/队友，6 不含自己，7 不含自己和宠物）；不用选返回 null */
  private useTargets(it: Item): [string, number][] | null {
    if (isRefineBook(it)) return learners(this.status);
    if (isAppraisalBook(it)) return null;
    if (it.target !== 1 && it.target !== 6 && it.target !== 7) return null;
    const out: [string, number][] = [];
    if (it.target === 1) out.push(['自己', 0]);
    if (it.target !== 7) this.status.pets.forEach((pet, i) => { if (pet && i < 5) out.push([petLabel(pet), i + 1]); });
    const me = this.status.player.name;
    this.status.party.forEach((m, i) => { if (m && m.name !== me) out.push([m.name, i + 6]); });
    return out;
  }

  /** 装备前记下数值，服务端发回新数值（P 状态）后算出加成写进 equipNote */
  private equipNote = '';
  private equipBefore: { what: string; at: number; v: Record<string, number> } | null = null;
  private beforeEquip(what: string) {
    const p = this.status.player as Record<string, unknown>;
    const v: Record<string, number> = {};
    for (const [k] of BONUS_KEYS) v[k] = Number(p[k] ?? 0);
    this.equipBefore = { what, at: Date.now(), v };
  }
  private afterEquip() {
    const b = this.equipBefore;
    if (!b) return;
    if (Date.now() - b.at > 5000) { this.equipBefore = null; return; }
    const p = this.status.player as Record<string, unknown>;
    const diff = BONUS_KEYS.map(([k, label]) => {
      const d = Number(p[k] ?? 0) - b.v[k];
      return d ? `${label} ${b.v[k]}→${Number(p[k])}（${d > 0 ? '+' : ''}${d}）` : '';
    }).filter(Boolean);
    this.equipBefore = null;
    this.equipNote = `${b.what}：${diff.length ? diff.join('，') : '数值没有变化'}`;
    if (!this.inv.hidden) this.renderInventory();
  }

  /** 人物窗当前是哪一页：原版人物窗下面有“队伍”钮（26080），点了换成伙伴窗，伙伴窗有“返回” */
  private charPage: 'main' | 'group' = 'main';
  /** 人物面板：数值以服务端为准；有升级点数时每项后面出 + 按钮 */
  // 属性回包会重建按钮，按住期间跟踪窗口上的指针和原角色。
  private repeatStat(b: HTMLButtonElement, stat: number, id?: string) {
    let repeated = false;
    b.addEventListener('click', e => {
      if (repeated && e.detail) e.stopImmediatePropagation();
    }, true);
    b.dataset.stat = String(stat);
    b.style.touchAction = 'none';
    b.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      repeated = false;
      const owner = this.status, view = this.viewing;
      let remaining = owner.skillUpPoints;
      const events = new AbortController(), opts = { signal: events.signal, capture: true };
      const rect = b.getBoundingClientRect();
      let timer = window.setTimeout(tick, 400);
      const stop = () => { clearTimeout(timer); events.abort(); };
      const panels = this;
      function tick() {
        if (panels.status !== owner || panels.viewing !== view || panels.charBox.hidden ||
            !owner.skillUpPoints || !panels.charBox.querySelector('[data-stat="' + stat + '"]')) return stop();
        if (owner.skillUpPoints <= remaining) {
          remaining = owner.skillUpPoints - 1;
          repeated = true;
          panels.onSkillUp(stat, id);
        }
        timer = window.setTimeout(tick, 120);
      }
      window.addEventListener('pointermove', p => {
        if (p.pointerId === e.pointerId && (p.clientX < rect.left || p.clientX > rect.right ||
            p.clientY < rect.top || p.clientY > rect.bottom)) stop();
      }, opts);
      for (const name of ['pointerup', 'pointercancel', 'blur', 'keydown']) window.addEventListener(name, stop, opts);
    });
  }
  private renderChar() {
    if (this.charPage === 'group') return this.renderGroup();
    if (document.documentElement.classList.contains('skin') && meta(26386)) return this.renderCharSkin();
    const p = this.status.player, box = this.charBox, pts = this.status.skillUpPoints;
    const who = el('div', 'sk-who', `${p.name ?? ''}　Lv${p.level ?? ''}`);
    const trn = p.transmigration ?? 0;
    if (trn >= 1 && trn <= 5) {
      const badge = el('span', '', `　${TRANS_STR[trn]}转`);
      badge.style.color = FONT_PAL[TRANS_COL[trn]];
      who.append(badge);
    }
    box.replaceChildren(el('div', 'title', '人物状态'), this.closeBtn(this.charBox), who);
    const titleRow = el('div', 'sk-who', `称号：${p.freeName || '（无）'} `);
    const tb = el('button', '', this.viewingCompanion ? '伙伴改名' : '改变称号'); tb.onclick = () => this.toggleName({ mode: 'title' });
    titleRow.append(tb);
    box.append(titleRow);
    const grid = el('div', 'stats');
    const row = (label: string, v: unknown, stat = -1) => {
      grid.append(el('span', 'k', label), el('span', 'v', String(v ?? '—')));
      if (stat >= 0 && pts > 0) { const b = el('button', 'plus', '+'); b.title = `加一点${label}`; b.onclick = () => this.onSkillUp(stat); this.repeatStat(b, stat); grid.append(b); }
      else grid.append(el('span', ''));
    };
    row('耐久力', `${p.hp}/${p.maxHp}`); row('气力', `${p.mp}/${p.maxMp}`); row('经验', `${p.exp}/${p.maxExp}`);
    row('体力', p.vital, 0); row('腕力', p.str, 1); row('耐力', p.tgh, 2); row('速度', p.dex, 3);
    row('攻击', p.atk); row('防御', p.def); row('敏捷', p.quick); row('魅力', p.charm);
    // 属性：原版人物窗是四根条（menu.cpp），不是一行字
    box.append(grid, attrBars([p.earth, p.water, p.fire, p.wind]), el('div', pts > 0 ? 'pts hot' : 'pts', pts > 0 ? `还有 ${pts} 点能力点可以分配（点 + 加一点）` : '升级后会得到能力点数'));
    const g = el('button', 'sk-group sk-26080 noskin', '队伍'); g.style.setProperty('--img', `url(${uiUrl(26080)})`); g.onclick = () => { this.charPage = 'group'; this.renderChar(); };
    box.append(g);
  }

  /**
   * 人物状态窗照原版 7.0 新版面（menu.cpp MENU_STATUS case 0，_NEWPANEL）：整张底图 26386（272×430，方向 D 高清版），
   * 窗口在 (4,4)。每个数字摆在底图上对应字牌的右边（坐标是底图里的像素）：
   *   原版代码里按窗口中心算的东西（加点钮 UP!、LEVEL UP POINT 牌和剩余点数、改變稱號钮、头像）照代码算，和底图对得上；
   *   按“一行一行往下加”算的数字，8.0 的底图比这份源码往下挪了 45 左右，就照底图的字牌摆。
   * 职业等级照原版写在 (177,113)「職業等級」字牌右边；职业大图标（29281 勇士 / 29282 巫师 / 29283 猎人）放在右上的方框里，点了开职业技能窗。
   * 原版有、这里空着的：英雄称号、“狀態說明”页（抗性、炼金，要另外的协议）。
   */
  private renderCharSkin() {
    const p = this.status.player, box = this.charBox, pts = this.status.skillUpPoints;
    box.classList.add('sk-full');
    box.replaceChildren();
    const txt = (v: unknown, x: number, y: number, w: number, align: 'left' | 'right' | 'center' = 'right', cls = '', color = '') => {
      const t = el('span', 'sv ' + cls, v == null ? '' : String(v));
      t.style.left = `calc(var(--u) * ${x})`; t.style.top = `calc(var(--u) * ${y})`; t.style.width = `calc(var(--u) * ${w})`; t.style.textAlign = align;
      if (color) t.style.color = color;
      box.append(t);
      return t;
    };
    // 图片按钮：(x, y) 是按钮图左上角在底图里的位置
    const btn = (up: number, down: number | null, x: number, y: number, label: string, tip: string, fn: () => void) => {
      const m = meta(up) ?? { ox: 0, oy: 0 };
      const b = imgButton(up, down, x - m.ox, y - m.oy, 'abs', label, tip, fn);
      box.append(b);
      return b;
    };
    // 头像（原版 pc.faceGraNo，画在 (216,168)+窗口，图自己居中）：放在右边方框里
    if (this.status.face) {
      const face = document.createElement('img'); face.className = 'sk-face'; face.alt = '';
      iconUrl(this.status.face).then((u) => { if (u) face.src = u; });
      box.append(face);
    }
    // 看伙伴时写他的显示名（老板可能给他改过名，跟成员牌一致）
    txt(this.viewingCompanion ? this.members().find((m) => m.id === this.viewing)?.name ?? p.name : p.name, 10, 31, 150, 'center');
    txt(p.dp, 188, 31, 64);
    // 转生数（原版 menu.cpp:371-373、10491-10492：0 转不显示，1~5 转显示 壹~伍 及原版色号；7.0 底图 26386 原位压着改变称号钮，改摆同行右侧空白处）
    const trn = p.transmigration ?? 0;
    if (trn >= 1 && trn <= 6) txt(TRANS_STR[trn], 220, 56, 40, 'center', '', FONT_PAL[TRANS_COL[trn]]);
    txt(p.level, 46, 106, 40);
    txt(p.exp, 60, 131, 92);
    txt(p.maxExp, 60, 155, 92);
    txt(p.hp, 60, 180, 44); txt(p.maxHp, 115, 180, 40);
    txt(p.mp, 52, 205, 44);
    txt(p.atk, 52, 230, 44); txt(p.def, 52, 254, 44); txt(p.quick, 52, 278, 44); txt(p.charm, 52, 303, 44);
    // 26386 的风属性刻度比等距排列低 1 像素。
    drawElementGems(box, [p.earth, p.water, p.fire, p.wind], 179.5, [218, 238, 258, 279]);
    // BASE STATUS：体力、腕力 / 耐力、速度
    txt(p.vital, 60, 360, 40); txt(p.str, 180, 361, 40);
    txt(p.tgh, 60, 380, 40); txt(p.dex, 180, 382, 40);
    const comp = this.viewingCompanion;
    const me = comp ? this.members().find((m) => m.id === this.viewing) : undefined;
    if (pts > 0 && (!comp || me?.manualStats)) {
      // 有剩余点数：LEVEL UP POINT 牌（压在 BASE STATUS 字上，原版就是这样）、黄字点数、四个 UP! 钮
      const plate = document.createElement('img'); plate.className = 'sk-pic'; plate.src = uiUrl(26075); plate.alt = '';
      Object.assign(plate.style, { position: 'absolute', left: 'calc(var(--u) * 79)', top: 'calc(var(--u) * 337)', width: 'calc(var(--u) * 112)', height: 'calc(var(--u) * 17)' });
      box.append(plate);
      txt(pts, 196, 338, 30, 'right', 'yel');
      const names = ['体力', '腕力', '耐力', '速度'];
      [[110, 357], [230, 357], [110, 377], [230, 377]].forEach(([x, y], k) => this.repeatStat(btn(26076, 26077, x, y, `加${names[k]}`, `把一点能力点加到${names[k]}上（还剩 ${pts} 点）`, () => this.onSkillUp(k, me?.id)), k, me?.id));
    }
    const prof = this.status.prof;
    if (prof.cls >= 1 && prof.cls <= 3) {
      txt(prof.level, 177, 106, 40, 'left');   // 原版 (177,113) 是字的基线附近，这里 top 对齐别的数字
      box.append(imgButton(29280 + prof.cls, null, 233, 95, 'abs', '职业技能', '打开职业技能窗。', () => this.onProfession(this.status)));
    }
    // 自己写的称号（原版 menu.cpp:10434 _NEWPANEL 摆在改变称号钮右边、转生数左边）
    if (comp) {
      txt(me?.note ?? '', 12, 56, 145, 'left');
      if (me?.inParty && me.awakened && location.port !== '5181') {
        const train = el('button', 'sk-awaken', '觉醒');
        train.title = '查看培养方案、手动加点与免费洗点';
        train.onclick = () => this.onTraining(me.id);
        box.append(train);
      }
      if (pts > 0 && !me?.manualStats) txt('升级的能力点会自动加',79,338,160,'left','yel');
      btn(26058, 26059, 8, 408, '伙伴改名', '给这位伙伴改名，留空恢复原名', () => this.toggleName({ mode: 'title' }));
      const inParty = !!me?.inParty;
      const b = el('button', 'sk-memact', inParty ? '离队' : '召回');
      b.title = inParty ? `让${me?.name ?? '伙伴'}离队，回萨姆吉尔村广场等你` : `把${me?.name ?? '伙伴'}叫到身边，重新入队`;
      b.onclick = () => this.onMemberAction(this.viewing);
      box.append(b);
    } else {
      if (p.freeName) txt(p.freeName, 90, 56, 126, 'left');
      btn(26078, 26079, 8, 52, '改变称号', '自己写一行称号（最多 6 个汉字或 12 个英文）', () => this.toggleName({ mode: 'title' }));
      btn(26080, null, 40, 408, '队伍', '看自己、宠物和队友的血和气', () => { this.charPage = 'group'; this.renderChar(); });
    }
    btn(26042, null, comp ? 184 : 152, 408, '关闭', '关闭人物状态窗', () => this.toggle(this.charBox));
  }

  /** 伙伴窗（原版 menu.cpp 人物窗第 2 页，CG_STATUS_WND_GROUP_WND）：只写数字，没有条。
   *  先是自己（名字、气、血/最大血），再是每只宠物（名字、血/最大血），再是队友（名字、气、血/最大血）。 */
  private renderGroup() {
    const p = this.status.player, box = this.charBox;
    box.classList.remove('sk-full');
    box.replaceChildren(el('div', 'title', '队伍'), this.closeBtn(this.charBox));
    const list = el('div', 'grouplist');
    const row = (name: string, mp: number | null, hp: number, maxHp: number) => {
      list.append(el('span', 'n', name), el('span', 'v', mp == null ? '' : `气 ${mp}`), el('span', 'v', `血 ${hp}/${maxHp}`));
    };
    row(p.name ?? '', p.mp ?? 0, p.hp ?? 0, p.maxHp ?? 0);
    for (const pet of this.status.pets) if (pet) row(petLabel(pet), null, pet.hp, pet.maxHp);
    for (const m of this.status.party) if (m && m.name !== p.name) row(m.name, m.mp, m.hp, m.maxHp);
    const back = el('button', 'sk-group', '返回'); back.onclick = () => { this.charPage = 'main'; this.renderChar(); };
    box.append(list, back);
  }

  private readonly petTeam = el('div', 'sk-win pet-team');
  private teamKey = '';
  private petOwners() {
    return this.members().map(m => ({ ...m, status: m.id === 'self' ? this.selfStatus : this.statusOf(m.id) }));
  }

  private renderPetTeam() {
    if (this.petBox.hidden || !this.petBox.classList.contains('sk-full')) return;
    const owners = this.petOwners();
    const selected = this.petPage === 'list' ? -1 : this.petNo;
    // 走路也会触发伙伴通知，只在显示数据有变化时重建格子。
    const key = JSON.stringify([owners.map(({ id, name, status: s }) =>
      [id, name, s?.face, s?.pets.map((p, slot) => p && [this.petStateOf(slot, s), p.gfx, p.freeName, p.name, p.level, p.petId, p.allocPoint, p.petRank, p.transmigration,
        p.growthData, p.ylv, p.yhp, p.yatk, p.ydef, p.yquick, p.maxHp, p.atk, p.def, p.quick, p.gearHp, p.gearAtk, p.gearDef, p.gearQuick])])]);
    if (key === this.teamKey) {
      this.petTeam.querySelectorAll<HTMLButtonElement>('button[aria-pressed]').forEach(button => {
        const on = button.dataset.owner === this.viewing &&
          (button.dataset.slot === undefined || Number(button.dataset.slot) === selected);
        if (button.getAttribute('aria-pressed') !== String(on)) button.setAttribute('aria-pressed', String(on));
      });
      return;
    }
    this.teamKey = key;
    const grid = this.petTeam;
    let drag: { id: string; slot: number; pet: number } | undefined;
    const clearTarget = () => grid.querySelector('.pt-target')?.classList.remove('pt-target');
    grid.style.setProperty('--owners', String(owners.length));
    grid.replaceChildren();
    for (const { id, name, status } of owners) {
      const owner = id === 'self' ? '自己' : name;
      const face = el('button', 'noskin pt-owner');
      face.title = `查看${owner}的宠物一览，调整出战、骑乘等状态`;
      face.dataset.owner = id;
      face.setAttribute('aria-pressed', String(id === this.viewing));
      if (status?.face) face.append(iconImg(status.face));
      face.append(el('b', '', owner));
      face.disabled = !status;
      face.onclick = () => this.pickPet(id, -1);
      grid.append(face);
      for (let slot = 0; slot < 5; slot++) {
        const pet = status?.pets[slot];
        const cell = el('button', 'noskin pt-pet');
        grid.append(cell);
        const expected = pet?.petId ?? -1;
        cell.ondragover = e => {
          if (!drag || !status || (drag.id === id && drag.slot === slot)) return;
          e.preventDefault();
          if (!cell.classList.contains('pt-target')) {
            clearTarget();
            cell.classList.add('pt-target');
          }
        };
        cell.ondragleave = () => cell.classList.remove('pt-target');
        cell.ondrop = async e => {
          if (!drag || !status || (drag.id === id && drag.slot === slot)) return;
          e.preventDefault();
          const source = drag;
          drag = undefined;
          clearTarget();
          const error = await this.onSortPets(source.id, source.slot, source.pet, id, slot, expected);
          if (error) return showBottomLine(error);
          if (!this.petBox.hidden) this.pickPet(id, slot);
        };
        if (!pet) {
          cell.tabIndex = -1;
          cell.setAttribute('aria-label', `${owner} 第${slot + 1}格 空`);
          continue;
        }
        const title = petLabel(pet);
        const turns = pet.transmigration ?? 0;
        const level = el('span', '', `Lv${pet.level}`);
        if (turns) level.prepend(el('strong', '', petTransText(turns)));
        const nameTag = el('b', '', title);
        nameTag.style.color = petNameColor(turns);
        const state = this.petStateOf(slot, status);
        const action = state === 'mail' ? '收回' : petActions[state];
        cell.append(level, iconImg(pet.gfx), nameTag);
        if (state !== 'rest') {
          const badge = el('i', 'pt-state', { battle:'战', ride:'骑', standby:'待', mail:'邮' }[state]);
          badge.dataset.state = state;
          badge.setAttribute('aria-hidden', 'true');
          cell.append(badge);
        }
        const label = `${owner} · ${title} · ${action} Lv${pet.level} · ${turns ? turns + '转' : '未转生'} · `;
        const showGrade = ({ grade }: GrowthResult) => {
          if (grade) level.append(paw(grade));
          cell.title = label + (grade?.name ?? '未评级');
          cell.setAttribute('aria-label', cell.title);
          cell.title += ' · 拖到空格移动，拖到另一只宠物上交换';
        };
        showGrade(petGrowth(pet));
        cell.dataset.owner = id;
        cell.dataset.slot = String(slot);
        cell.setAttribute('aria-pressed', String(id === this.viewing && selected === slot));
        cell.draggable = expected >= 0;
        cell.ondragstart = e => {
          if (!e.dataTransfer || !grid.contains(cell)) return e.preventDefault();
          drag = { id, slot, pet: expected };
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-pet-slot', String(slot));
        };
        cell.ondragend = () => { drag = undefined; clearTarget(); };
        cell.onclick = () => this.pickPet(id, slot);
      }
    }
  }

  private pickPet(id: string, slot: number) {
    const s = this.petOwners().find(m => m.id === id)?.status;
    if (!s || (slot >= 0 && !s.pets[slot])) return;
    const skills = this.petPage === 'skills';
    this.closePopup();
    this.closeName(true);
    this.merge = this.mergeBefore = null;
    this.mergeNote = '';
    this.setView(id);
    if (this.viewing !== id || this.status !== s) return;
    this.petPage = slot < 0 ? 'list' : skills ? 'skills' : 'status';
    this.petNo = Math.max(0, slot);
    this.renderPets();
    if (innerWidth < 720) this.petBox.scrollIntoView({ block: 'start' });
  }

  private stepPet(d: number) {
    const all = this.petOwners().flatMap(({ id, status }) =>
      status?.pets.flatMap((p, slot) => p ? [{ id, slot }] : []) ?? []);
    const i = all.findIndex(p => p.id === this.viewing && p.slot === this.petNo);
    if (i < 0) return;
    const next = all[(i + d + all.length) % all.length];
    this.pickPet(next.id, next.slot);
  }

  private petIdentity = '';
  /** 宠物窗哪一页（原版 petWndNo）：0 一览、1 宠物状况、2 宠物技能；petNo 是状况/技能页看的那只 */
  private petPage: 'list' | 'status' | 'skills' = 'list';
  private petNo = 0;
  private petStateOf(no: number, s = this.status) {
    if (this.rideSlotOf(s) === no) return 'ride';
    if (s.battlePet === no) return 'battle';
    return s.petState[no] === 1 ? 'standby' : s.petState[no] === 4 ? 'mail' : 'rest';
  }
  onPetState: (no: number, st: number) => void = () => {};

  canControlPet: (s: StatusStore) => boolean = () => false;

  private petStateButton(no: number, x: number, y: number) {
    const status = this.status, pet = status.pets[no];
    if (!pet) return;
    const state = this.petStateOf(no);
    const id = [pet.petId, pet.gfx, pet.allocPoint, pet.freeName].join('/');
    const label = state === 'mail' ? '收回' : petActions[state];
    const b = el('button', 'noskin pet-medallion pet-state-button');
    b.title = petLabel(pet) + ' · ' + label + '（点击切换）';
    b.dataset.state = label;
    b.setAttribute('aria-label', b.title);
    const full = this.petPage === 'status';
    if (full) b.textContent = state === 'mail' ? '邮件' : state === 'standby' ? '待机' : label;
    this.petBox.append(kit(this.petBox).pos(b, x, y, full ? 76 : 26, 26));
    b.onclick = (e) => {
      e.stopPropagation();
      const valid = () => {
        if (this.status !== status || status.pets[no] !== pet || this.petStateOf(no) !== state ||
            [pet.petId, pet.gfx, pet.allocPoint, pet.freeName].join('/') !== id) {
          showBottomLine('宠物状态已变化，请重新选择'); return false;
        }
        if (!this.canControlPet(status)) {
          showBottomLine('请在战斗结束、队员归队后调整宠物状态'); return false;
        }
        return true;
      };
      if (!valid()) return;
      const r = b.getBoundingClientRect();
      this.closePopup();
      const menu = el('div', 'sk-win sk-targetpop pet-state-menu');
      menu.setAttribute('role', 'group');
      menu.setAttribute('aria-label', petLabel(pet));
      for (const target of ['battle', 'ride', 'standby', 'rest'] as const) {
        if (state === 'mail' && target !== 'rest') continue;
        const choice = el('button', 'noskin pet-medallion');
        choice.title = choice.dataset.state = petActions[target];
        choice.setAttribute('aria-label', choice.title);
        choice.setAttribute('aria-pressed', String(target === state));
        choice.onclick = () => {
          this.closePopup();
          if (!valid() || target === state) return;
          const error = setPetAction(status, no, target, this);
          if (error) showBottomLine(error);
          else this.renderPets();
        };
        menu.append(choice);
      }
      document.body.append(menu);
      const left = r.left - menu.offsetWidth - 8;
      menu.style.left = Math.max(4, Math.min(left >= 4 ? left : r.right + 8, innerWidth - menu.offsetWidth - 4)) + 'px';
      menu.style.top = popTop(r.top, menu.offsetHeight) + 'px';
      this.mountPopup(menu);
    };
  }

  private stopPetPreview() {
    this.petPreview?.view.stop();
    this.petPreview = undefined;
  }

  private displayPets() {
    const pets = this.status.pets, mount = this.battleMount(this.status);
    if (!mount || mount.slot < 0) return pets;
    return pets.map((pet, i) => pet && i === mount.slot ? { ...pet, hp: mount.hp } : pet);
  }

  /** 宠物窗照原版（menu.cpp 宠物窗 case 0/1/2）：一览 26044、状况 26045、技能 26130，都是整张底图，窗口在 (4,4) */
  private renderPetsSkin() {
    const box = this.petBox, pets = this.displayPets(), p = this.status.player;
    // K 包会原位改写宠物对象，换主或换槽后不能继续确认上一只的操作。
    const current = this.status.pets[this.petNo];
    const identity = JSON.stringify([this.viewing, this.petNo, current?.petId, current?.gfx, current?.allocPoint, current?.freeName]);
    if (identity !== this.petIdentity) {
      this.petIdentity = identity;
      this.closePopup();
      if (this.nameMode?.mode === 'pet') this.closeName(true);
      this.merge = this.mergeBefore = null;
      this.mergeNote = '';
    }
    // 12-16 老板：正在看的那只给了伙伴 / 丢了，先退回一览再定底图（以前底图还是状况页，一览的字压在上面错位）
    if (this.petPage !== 'list' && !pets[this.petNo]) this.petPage = 'list';
    if (this.petPage !== 'status' || this.petPreview?.gfx !== pets[this.petNo]?.gfx) this.stopPetPreview();
    box.classList.add('sk-full'); box.dataset.page = this.petPage;
    box.replaceChildren();
    const k = kit(box);
    const have = pets.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    this.renderPetTeam();
    if (this.petPage === 'list') {
      // 一览：每只两行，名字一行、Lv/耐久一行，按有的宠物往下排（原版 y 每只加 51）；左边状态钮，右边地水火风小图标
      const COL: Record<string, string> = { rest: FONT_PAL[0], standby: FONT_PAL[1], battle: FONT_PAL[4], mail: FONT_PAL[5], ride: FONT_PAL[4] };
      have.forEach((no, row) => {
        const pet = pets[no]!, st = this.petStateOf(no), y = 31 + row * 51, col = COL[st];
        const name = k.txt(petLabel(pet), 69, y, 140, 'center', petNameColor(pet.transmigration));
        name.classList.add('link'); name.title = '看这只宠物的状况';
        name.onclick = () => { this.petNo = no; this.petPage = 'status'; this.renderPets(); };
        this.petStateButton(no, 22, y + 1);
        // 地水火风：有的属性按顺序最多画两个，大于 50 用大图标
        petElements(pet).forEach((g, j) => { const m = meta(g) ?? { w: 16, h: 16 }; k.pic(g, 228 + j * 16 - m.w / 2, y + 8 - m.h / 2); });
        k.txt(pet.level, 119, y + 24, 21, 'right', col);
        k.txt(pet.hp, 175, y + 24, 28, 'right', col);
        k.txt(pet.maxHp, 224, y + 24, 28, 'right', col);
      });
      if (!have.length) {
        k.txt('你没有宠物', 76, 31, 150, 'left');
        k.btn(26042, null, 96, 291, '关闭', '关闭宠物窗', () => this.toggle(this.petBox));
      } else {
        k.btn(26056, null, 40, 291, '宠物状况', '看宠物的详细状况', () => { this.petNo = have[0]; this.petPage = 'status'; this.renderPets(); });
        k.btn(26042, null, 152, 291, '关闭', '关闭宠物窗', () => this.toggle(this.petBox));
      }
      return;
    }
    const pet = pets[this.petNo]!;
    if (this.petPage === 'status') {
      // 宠物状况（26045）：右上画宠物，左边一列数字，右侧属性条和主角丢宠物按钮右端对齐在 x=260
      // 状态更新时复用画布，避免每次收到属性包都从第一帧开始。
      if (!this.petPreview) {
        const view = new SpritePreview(116, 96);
        view.dir = PET_PREVIEW_DIR;
        view.fallbackDirs = PET_PREVIEW_DIRS;
        view.action = 3;
        view.canvas.className = 'sk-spr';
        this.petPreview = { gfx: pet.gfx, view };
        void loadSpr(pet.gfx).then((spr) => {
          if (this.petPreview?.view !== view) return;
          const idle = pickPreviewSeq(spr, 3, view.dir, view.fallbackDirs);
          if (!idle?.frames.some(f => f.bmp !== idle.frames[0].bmp)) view.action = 4;
          if (!pickPreviewSeq(spr, view.action, view.dir, view.fallbackDirs) && !pickPreviewSeq(spr, 3, view.dir, view.fallbackDirs)) {
            this.stopPetPreview();
            view.canvas.remove();
            k.sprite(pet.gfx, 200, 144);
            return;
          }
          bindPreviewTurn(view, spr);
          void view.set(pet.gfx);
        });
      }
      box.append(k.pos(this.petPreview.view.canvas, 142, 78, 116, 96));
      const transText = petTransText(pet.transmigration);
      k.txt(petLabel(pet), 15, 36, 150, 'left', petNameColor(pet.transmigration));
      k.btn(26058, 26059, 15, 61, '更改姓名', '给宠物改名字（最多 16 个字，留空恢复原名）', () => this.onClickRenamePet(this.petNo));
      k.txt(pet.level, 72, 85, 21);
      if (transText) k.txt(transText, 100, 85, 36, 'left', petNameColor(pet.transmigration)).classList.add('pet-trans');
      k.txt(pet.exp < 0 ? '' : pet.exp, 50, 109, 88, 'right'); k.txt(pet.maxExp, 50, 133, 88, 'right');
      k.txt(pet.hp, 68, 157, 28); k.txt(pet.maxHp, 115, 157, 28, 'left');
      k.txt(pet.atk, 72, 181, 21); k.txt(pet.def, 72, 205, 21); k.txt(pet.quick, 72, 229, 21); k.txt(pet.ai, 72, 253, 21);
      drawElementGems(box, [pet.earth, pet.water, pet.fire, pet.wind], 180.5, [180, 204, 228, 252]);
      k.btn(26046, null, 152, PET_ACTION_Y, '宠物技能', '看这只宠物的技能', () => { if (this.nameMode?.mode === 'pet') this.closeName(true); this.petPage = 'skills'; this.renderPets(); });
      k.btn(26180, 26181, 46, 312, '上一只', '上一只宠物', () => this.stepPet(-1));
      k.btn(26182, 26183, 90, 312, '下一只', '下一只宠物', () => this.stepPet(1));
      k.btn(26043, null, 152, 312, '回上一页', '回到宠物一览', () => { if (this.nameMode?.mode === 'pet') this.closeName(true); this.petPage = 'list'; this.renderPets(); });
      const anchor = document.createComment("宠物闪光"); box.append(anchor);
      box.append(growthStrip(pet, () => {
        if (anchor.parentNode) anchor.replaceWith(sparkleLayer(200, 166));
      }));
      this.petStateButton(this.petNo, 182, 30);
      this.transferBtn(box, 'pet', this.petNo, petLabel(pet));
      this.dropPetBtn(box, this.petNo, petLabel(pet));
      if (this.viewingCompanion) this.compPetTransBtn(box, this.petNo, pet);
      return;
    }
    // 宠物技能（26130）：七条技能栏（26131~），名字一行一个，指着的那条下面写说明；加工、料理这类平时用的技能点了选道具合成
    const skills = this.status.petSkills[this.petNo] ?? [];
    const wm = meta(26130) ?? { ox: -136, oy: -174 };
    for (let i = 0; i < (pet.maxSkill || 7) && i < 7; i++) { const m = meta(26131 + i); if (m) k.pic(26131 + i, -wm.ox + m.ox, -wm.oy + m.oy); }
    k.txt(petLabel(pet), 12, 32, 200, 'left', petNameColor(pet.transmigration));
    const memo = k.pos(el('div', 'sv memo'), 32, 252, 220, 60); box.append(memo);
    skills.forEach((sk) => {
      const t = k.txt(sk.name, 57, 59 + sk.slot * 25, 190, 'left', sk.field === 1 ? FONT_PAL[7] : FONT_PAL[0]);
      t.classList.add('link');
      t.onmouseenter = () => { memo.textContent = sk.memo; };
      if (sk.field === 2 && (sk.id === 200 || sk.id === 201 || sk.id === 202)) {
        const id = sk.id;
        t.onclick = () => this.showCraft(id, this.petNo);
      } else if (isCraftSkill(sk)) t.onclick = () => { this.merge = { pet: this.petNo, skill: sk.slot, name: sk.name, mode: craftMode(sk), picked: [] }; this.mergeNote = ''; this.renderPets(); };
    });
    k.btn(26180, 26181, 40, 322, '上一只', '上一只宠物', () => this.stepPet(-1));
    k.btn(26182, 26183, 84, 322, '下一只', '下一只宠物', () => this.stepPet(1));
    k.btn(26043, null, 146, 322, '回上一页', '回到宠物状况', () => { this.petPage = 'status'; this.merge = null; this.renderPets(); });
    // 合成选道具（我们的做法，原版是开道具窗选）：贴在宠物窗右边
    if (this.merge?.pet === this.petNo || this.mergeNote) {
      const side = el('div', 'sk-win sk-side');
      if (this.merge?.pet === this.petNo) side.append(this.mergeBox());
      if (this.mergeNote) side.append(el('div', 'bonus', this.mergeNote));
      box.append(side);
    }
  }

  private renderPets() {
    if (this.petBox.hidden) return;
    if (document.documentElement.classList.contains('skin') && meta(26044)) return this.renderPetsSkin();
    const box = this.petBox;
    box.replaceChildren(el('div', 'title', '宠物'), this.closeBtn(this.petBox));
    const pets = this.displayPets();
    if (!pets.some(Boolean)) box.append(el('div', '', '还没有宠物'));
    pets.forEach((pet, no) => {
      if (!pet) return;
      const card = el('div', 'petcard');
      const row = el('div', 'petrow');
      row.dataset.no = String(no);
      const petName = el('b', '', petLabel(pet));
      petName.style.color = petNameColor(pet.transmigration);
      const trans = petTransText(pet.transmigration);
      row.append(iconImg(pet.gfx), petName, el('span', '', trans ? `  ${trans} Lv${pet.level}` : `  Lv${pet.level}`));
      const rb = el('button', '', '改名'); rb.onclick = () => this.onClickRenamePet(no); row.append(rb);
      if (this.status.battlePet === no) row.append(el('em', 'tag', '出战中'));
      else if (this.rideSlotOf(this.status) !== no && !this.battleMount(this.status)) { const b = el('button', '', '设为出战'); b.onclick = () => this.onSelectPet(no); row.append(b); }
      // 骑宠：服务端只认学过骑乘（learnride ≥ 宠物等级）、忠诚 100、人物造型有对应骑乘图的宠物，不行会在聊天框说原因
      if (this.rideSlotOf(this.status) === no) { row.append(el('em', 'tag', '骑乘中')); const b = el('button', '', '下来'); b.disabled = !!this.battleMount(this.status); b.onclick = () => this.onRide(-1); row.append(b); }
      else if (this.status.battlePet !== no && this.rideSlotOf(this.status) < 0 && !this.battleMount(this.status)) { const b = el('button', '', '骑乘'); b.onclick = () => this.onRide(no); row.append(b); }
      card.append(row);
      card.append(el('div', 'petstats', `血 ${pet.hp}/${pet.maxHp}　气 ${pet.mp}/${pet.maxMp}　经验 ${pet.exp < 0 ? "—" : pet.exp}/${pet.maxExp}`));
      card.append(el('div', 'petstats', `攻 ${pet.atk}　防 ${pet.def}　敏 ${pet.quick}`));
      card.append(attrBars([pet.earth, pet.water, pet.fire, pet.wind]));   // 原版宠物窗也是四根条
      card.append(loyaltyRow(pet.ai));
      const skills = this.status.petSkills[no] ?? [];
      const sk = el('div', 'skills');
      sk.append(el('span', 'k', `技能（${skills.length}/${pet.maxSkill || 7}）：`));
      if (!skills.length) sk.append(el('span', '', '无'));
      for (const k of skills) {
        const t = el('span', 'skill', k.name); t.title = k.memo; sk.append(t);
        // 加工、料理、镶宝石这类平时用的技能（场合 2）：点了选道具合成/镶嵌
        if (isCraftSkill(k)) {
          const b = el('button', 'use', `用${k.name}`);
          b.onclick = () => {
            if (k.id === 200 || k.id === 201 || k.id === 202) return this.showCraft(k.id, no);
            this.merge = { pet: no, skill: k.slot, name: k.name, mode: craftMode(k), picked: [] }; this.mergeNote = ''; this.renderPets(); };
          sk.append(b);
        }
      }
      card.append(sk);
      if (this.merge?.pet === no) card.append(this.mergeBox());
      box.append(card);
    });
    if (this.mergeNote) box.append(el('div', 'bonus', this.mergeNote));
  }

  // 登录时伙伴尚未组队，旧 K 包的改名标记可能已过期。提交时由服务端核验当前归属。
  private onClickRenamePet(no: number) {
    if (!this.status.pets[no]) return;
    this.toggleName({ mode: 'pet', petNo: no });
  }

  /** 开关改名/改称号小窗（原版 menu.cpp:10363-10390、11482-11511：同窗再点一次关掉） */
  private toggleName(next: { mode: 'title' } | { mode: 'pet'; petNo: number }) {
    const same = this.nameMode && this.nameMode.mode === next.mode
      && (next.mode === 'title' || (this.nameMode.mode === 'pet' && this.nameMode.petNo === next.petNo));
    if (!this.nameBox.hidden && same) { this.closeName(); return; }
    this.nameMode = next;
    sfx.no(202);
    this.renderNameBox();
  }

  /** 改名/改称号小窗：原版 menu.cpp:10700-10735、13814-13840 共用底图 CG_NAME_CHANGE_WND (26049)、确定 26093、取消 26050 */
  private renderNameBox() {
    const m = this.nameMode;
    if (!m) return;
    const box = this.nameBox;
    const isPet = m.mode === 'pet';
    const pet = isPet ? this.status.pets[m.petNo] : null;
    if (isPet && !pet) { this.closeName(true); return; }
    const companion = !isPet && this.viewingCompanion ? this.members().find(c => c.id === this.viewing) : undefined;
    if (!isPet && this.viewingCompanion && !companion) { this.closeName(true); return; }
    const initial = companion ? companion.name : isPet ? (pet!.freeName || pet!.name) : (this.status.player.freeName ?? '');
    const hintText = companion ? '最多 6 个字，留空恢复原名' : isPet ? '最多 16 个字，留空恢复原名' : '最多 6 个汉字或 12 个英文';
    const skin = document.documentElement.classList.contains('skin') && !!meta(26049);

    box.dataset.mode = m.mode;
    box.replaceChildren();

    const input = document.createElement('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.value = initial;
    input.placeholder = hintText;
    if (isPet) input.maxLength = 16;

    const errLine = el('div', 'hint', '');
    const setErr = (msg: string) => {
      input.classList.toggle('bad', !!msg);
      if (!skin) errLine.textContent = msg;
      showBottomLine(msg);
    };

    const submit = () => {
      const val = input.value;
      const err = companion && [...val].length > 6 ? '伙伴名字最多 6 个字'
        : companion && val && this.members().some(c => c.id !== companion.id && (c.name === val || c.charName === val)) ? '队伍里已经有人用这个名字'
        : validateNameInput(companion ? 'pet' : m.mode, val);
      if (err) { sfx.no(220); setErr(err); input.focus(); return; }
      if (isPet && !this.canControlPet(this.status)) return setErr('请在战斗结束、队员归队后改名');
      if (isPet) this.onRenamePet(m.petNo, val);
      else if (companion) {
        this.onRenameCompanion(companion.id, val || companion.charName || companion.name);
        this.renderChar();
      } else this.onSetTitle(val);
      this.closeName();
    };

    // 输入法组字期间不把回车当提交、不把 Esc 当关窗（macOS / 中文 IME 兼容）
    let composing = false;
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    input.addEventListener('input', () => { if (input.classList.contains('bad')) setErr(''); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing || composing || e.keyCode === 229) return;
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.closeName(); }
    });

    if (skin) {
      box.classList.add('sk-full');
      const k = kit(box);
      input.className = 'sk-namein';
      box.append(k.pos(input, 20, 26, 232, 20));
      // 按钮坐标照原版 menu.cpp:10730-10733、13835-13838（x=20,y=60；OK 锚点 x+60,y+7，Cancel 锚点 x+170,y+7，按钮 80×16 偏移 -40,-8）
      k.btn(26093, null, 40, 59, '确定', companion ? '确认修改伙伴名字' : isPet ? '确认修改宠物名字' : '确认修改称号', submit);
      k.btn(26050, null, 150, 59, '取消', '取消修改', () => this.closeName());
    } else {
      box.classList.remove('sk-full');
      const bar = el('div', 'buttons');
      const ok = el('button', '', '确定'); ok.onclick = submit;
      const no = el('button', '', '取消'); no.onclick = () => this.closeName();
      bar.append(ok, no);
      box.append(el('div', 'title', companion ? '伙伴改名' : isPet ? '更改宠物姓名' : '改变称号'), input, errLine, bar);
    }

    box.hidden = false;
    setTimeout(() => { input.focus(); input.select(); });
  }

  private craft?: ReturnType<typeof openCraft>;
  craftFloor = (fl:number) => String(fl);
  craftCurrentFloor = () => 0;
  isPure80() { return false; }
  craftGo = (_fl:number, _x:number, _y:number, _label:string) => {};
  canCraft = (_owner:StatusStore) => false;
  closeCraft() { this.craft?.close(); this.craft = undefined; }
  private craftButtons() {
    return ([200,201,202] as const).map(id => {
      const b = el('button', 'noskin craft-open', skillNames[id]);
      b.dataset.label = skillNames[id];
      b.onclick = () => this.showCraft(id);
      return b;
    });
  }
  private showCraft(skill:Skill, pet = -1, target = -1) {
    this.closeCraft();
    const owner = this.status;
    this.craft = openCraft(owner, skill, pet, {
      icon:iconUrl, floor:this.craftFloor, currentFloor:this.craftCurrentFloor, pure80:this.isPure80(),
      refine:id => this.showCraft(202, -1, id),
      pantry:text => { if (owner === this.status && this.canCraft(owner)) this.onPantry(text); },
      go:(fl,x,y,label) => {
        if (this.inventoryOpen) this.toggleItems();
        if (!this.petBox.hidden) this.togglePets();
        this.craftGo(fl,x,y,label);
      },
      send:(no,slot,data) => {
        if (owner !== this.status || !this.canCraft(owner)) return false;
        this.onPetSkill(no,slot,data);
        return true;
      },
    }, target);
  }

  /** 修复和镶嵌保留技能窗的专用选料规则。 */
  onPantry: (text: string) => void = () => {};
  onPetSkill: (pet: number, skill: number, data: string) => void = () => {};
  private merge: { pet: number; skill: number; name: string; mode: CraftMode; picked: number[] } | null = null;
  private mergeNote = '';
  private mergeBefore: { mode: CraftMode; items: (CraftSnapshotItem | null)[] } | null = null;
  private mergeBox() {
    const m = this.merge!, items = this.status.items;
    const isInslay = m.mode === 'inslay';
    const wrap = el('div', 'merge');
    wrap.append(el('div', 'k', m.mode === 'repair'
      ? '选择 1 件耐久低于 80% 的装备和 1 份对应材料或修复之石，成功后消耗材料。'
      : isInslay
      ? `${m.name}：选择 1 件精工装备和 1~3 颗宝石（可从同一叠选择多颗）`
      : `${m.name}：选择道具和数量（至少 2 件，身上要留一格空位）`));
    const list = el('div', 'mlist');
    const updateGo = () => { go.disabled = !canSubmitCraft(m.mode, m.picked, items); };
    for (let slot = EQUIP_SLOTS; slot < items.length; slot++) {
      const it = items[slot];
      if (!it) continue;
      const lab = el('label', 'mitem');
      const pick = (n: number) => {
        m.picked = m.picked.filter(x => x !== slot);
        for (let i = 0; i < n; i++) m.picked.push(slot);
        updateGo();
      };
      const limit = craftLimit(m.mode, it);
      const label = it.name + (it.pile > 1 ? ' ×' + it.pile : '');
      if (limit > 1) {
        const qty = document.createElement('select');
        for (let n = 0; n <= limit; n++) qty.add(new Option(String(n), String(n)));
        qty.value = String(m.picked.filter(x => x === slot).length);
        qty.onchange = () => pick(Number(qty.value));
        lab.append(qty, document.createTextNode(label));
      } else {
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = m.picked.includes(slot);
        cb.disabled = !limit;
        cb.onchange = () => pick(Number(cb.checked));
        lab.append(cb, document.createTextNode(label));
      }
      list.append(lab);
    }
    const go = el('button', '', `开始${m.name}`);
    updateGo();
    go.onclick = () => {
      if (!canSubmitCraft(m.mode, m.picked, items)) return;
      this.mergeBefore = { mode: m.mode, items: this.status.items.map(x => x ? { name: x.name, n: x.pile || 1, memo: x.memo ?? '' } : null) };
      this.mergeNote = `${m.name}中……`;
      sfx.no(115); this.onPetSkill(m.pet, m.skill, m.picked.join('|'));
      this.merge = null;
      this.renderPets();
    };
    const cancel = el('button', '', '取消');
    cancel.onclick = () => { this.merge = null; this.renderPets(); };
    wrap.append(list, go, cancel);
    return wrap;
  }
  /** 服务端回了 PS：成功就对比道具栏，说出用掉了什么、做出了什么/镶嵌了哪件装备 */
  petSkillResult(ok: number, no: number, slot: number, from = 'self') {
    if (from !== this.viewing) return;
    if (this.craft?.win.open) this.craft.result(ok,no,slot);
    const before = this.mergeBefore;
    this.mergeBefore = null;
    if (!before) return;
    const finish = () => {
      this.mergeNote = summarizeCraftResult(before.mode, ok, before.items, this.status.items);
      this.renderPets();
      if (!this.inv.hidden) this.renderInventory();
    };
    setTimeout(finish, 600);   // 道具栏的更新（I 状态）和 PS 回复前后脚到，等一下再对比
  }

}

/** 宠物预览可用的朝向编号（取当前动作，缺则回退到站立动作 3） */
export function previewDirs(spr: { actions?: Record<string, Record<string, { frames?: unknown[] }>> } | null, action: number): number[] {
  const act = spr?.actions?.[String(action)] ?? spr?.actions?.['3'];
  if (!act) return [];
  return Object.entries(act)
    .filter(([, d]) => (d?.frames?.length ?? 0) > 0)
    .map(([k]) => Number(k))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
}

/** 给宠物预览画布绑单击转向（只在实际存在的方向间循环，保持动画） */
export function bindPreviewTurn(view: SpritePreview, spr: Parameters<typeof previewDirs>[0]): number[] {
  const dirs = previewDirs(spr, view.action);
  if (dirs.length && !dirs.includes(view.dir) && view.fallbackDirs?.length) {
    view.dir = view.fallbackDirs.find(dir => dirs.includes(dir)) ?? dirs[0];
  }
  if (dirs.length <= 1) return dirs;
  const canvas = view.canvas;
  canvas.style.pointerEvents = 'auto';
  canvas.style.cursor = 'pointer';
  canvas.title = '单击切换朝向';
  canvas.onclick = (e) => {
    e?.stopPropagation?.();
    const cur = dirs.indexOf(view.dir);
    view.dir = dirs[(cur < 0 ? 1 : cur + 1) % dirs.length];
  };
  return dirs;
}

/** 忠诚：原版宠物窗只写数字（menu.cpp sprintf "%3d"），没有条和说明字。
 *  （算法备查，服务端 battle.c BATTLE_PetLoyalCheck、char.c：忠诚 = 人物等级×魅力×1.1 ÷（宠物等级×难驯度）×100，最多 100，
 *   再加平时攒的：升级 +5、陪你打赢 +0.01、打赢比自己高的 +0.2、被回复 +0.1、被复活 +3；倒下 -5、被你打 -2。80 以下战斗里会按概率不听指挥。） */
/** 照原版整张底图的窗口里摆东西的小工具：坐标都是底图里的像素（1 倍） */
export function kit(box: HTMLElement) {
  const pos = <T extends HTMLElement>(e: T, x: number, y: number, w?: number, h?: number): T => {
    e.style.left = `calc(var(--u) * ${x})`; e.style.top = `calc(var(--u) * ${y})`;
    if (w != null) e.style.width = `calc(var(--u) * ${w})`;
    if (h != null) e.style.height = `calc(var(--u) * ${h})`;
    return e;
  };
  /** 一段字：(x, y) 左上角，w 宽，align 对齐，color 原版字色 */
  const txt = (v: unknown, x: number, y: number, w: number, align = 'right', color = '') => {
    const t = pos(el('span', 'sv', v == null ? '' : String(v)), x, y, w);
    t.style.textAlign = align; if (color) t.style.color = color;
    box.append(t);
    return t;
  };
  /** 图片按钮：(x, y) 是按钮图左上角 */
  const btn = (up: number, down: number | null, x: number, y: number, label: string, tip: string, fn: () => void) => {
    const m = meta(up) ?? { ox: 0, oy: 0 };
    const b = imgButton(up, down, x - m.ox, y - m.oy, 'abs', label, tip, fn);
    box.append(b);
    return b;
  };
  /** 一张界面图：(x, y) 是图的左上角 */
  const pic = (g: number, x: number, y: number) => {
    const m = meta(g) ?? { w: 0, h: 0 };
    const im = document.createElement('img'); im.className = 'sk-pic'; im.src = uiUrl(g); im.alt = ''; im.draggable = false;
    im.style.position = 'absolute';
    box.append(pos(im, x, y, m.w, m.h));
    return im;
  };
  /** 造型的静止图（宠物、道具），(ax, ay) 是脚底锚点 */
  const sprite = (no: number, ax: number, ay: number) => {
    const im = document.createElement('img'); im.className = 'sk-spr'; im.alt = ''; im.draggable = false;
    iconInfo(no).then((m) => { if (m) { im.src = m.url; pos(im, ax + m.ox, ay + m.oy, m.w, m.h); } });
    box.append(im);
    return im;
  };
  return { pos, txt, btn, pic, sprite };
}

function loyaltyRow(ai: number | undefined) {
  return el('div', 'loyal', `忠诚 ${ai == null ? '—' : String(ai).padStart(3)}`);
}

/** 校验宠物名 / 称号（对照服务端 common/gmsv_server_recv.c:836-839、2095-2129、2502-2519 及原版 chat.cpp:986） */
function validateNameInput(mode: 'pet' | 'title', val: string): string {
  // 服务端 checkStringErr 拦截 ASCII <= 0x20（空格/控制符）、0x7f、'、;；协议状态包分隔与转义拦截 |、\
  if (/[\x00-\x20\x7f'|\\;]/.test(val)) return `${mode === 'pet' ? '名字' : '称号'}不能含空格或 | \\ ' ; 等符号`;
  if (mode === 'pet') {
    if ([...val].length > 16) return '宠物名字最多 16 个字';
  } else {
    if (toGbk(val).length > 12) return '称号太长（最多 6 个汉字或 12 个英文）';
  }
  return '';
}

// 每格宽 8，中心对准各自底图的刻线。服务端每 10 点填满一格。
function drawElementGems(box: HTMLElement, values: (number | undefined)[], left: number, tops: number[]) {
  values.forEach((v, k) => {
    const row = el('div');
    setElementGems(row, k, v);
    row.style.left = `calc(var(--u) * ${left})`;
    row.style.top = `calc(var(--u) * ${tops[k]})`;
    box.append(row);
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
