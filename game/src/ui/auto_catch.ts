import exploration from '../data/quest_exploration.json' with { type: 'json' };
import { legacyPetName, petLabel } from './pet_label.ts';
// 自动捉宠（12-11 老板方案；原版没有，私服常见的功能）：
//   1. 开关和定向抓列表都存在本机，按账号/端口前缀区分（store.ts skey）。
//   2. 12-17 老板简化成两样（原来「只捉一级 / 只捉新宠 / 点亮就放」三个开关太绕）：
//      - 勾了的宠（定向抓），每只标「任务」或「培养」：任务随便几级都抓，培养只抓 1 级；培养可开启战后品级筛选。
//        比人高 5 级以上服务端抓不了（server/gmsv/battle/battle_event.c:3707）。
//      - 「点亮图鉴」开着：没勾的宠里图鉴还没有的就抓，不管等级，记进图鉴后放生（1 级和任务宠留着）。
//      两样都没有就不抓。
//   3. 战斗里的催眠、压血、捕捉决策在 battle.ts runAi()。
import { dexKey, skey } from '../store.ts';
import { claimSlot, showBottomLine } from './skin.ts';
import QUEST_PETS_LIST from '../data/quest_pets.json' with { type: 'json' };
const QUEST_PETS = new Set<string>(QUEST_PETS_LIST as string[]);
import ENCOUNTER_DATA from '../data/encounter.json' with { type: 'json' };
import SPECIAL_FLOORS from '../data/special_floors.json' with { type: 'json' };
const specialFloors = new Set<number>(SPECIAL_FLOORS);

export interface EncounterEntry {
  name: string;
  gfx: number;
  lvMin: number;
  lvMax: number;
}

// 盖洛比的任务怪 2223 可捕捉，但模板 8 不计入图鉴。带富商的货物才会出现。
const cargoPet = { name: '巨大玛恩摩', gfx: 100355, lvMin: 60, lvMax: 60 };

export interface PokedexZone {
  fl: number;
  x: number;
  y: number;
  label: string;
  lvMin: number;
  lvMax: number;
  prob: number;
}

/** 野外以外的获得方式（tools/encounter_table.mjs 第 5 节：NPC 事件给、NPC 战斗里能抓、带道具才遇得到；12-17 老板要写清楚） */
export interface PokedexHow {
  kind: 'npc' | 'item';
  source?: string;
  trans?: number;
  axe?: boolean;
  byVillage?: number[];
  entrance?: boolean;
  questId?: string;
  questBit?: number;
  questTrans?: number;
  text: string;
  fl: number;
  x: number;
  y: number;
}

export interface PokedexPet {
  no: number;
  name: string;
  gfx: number;
  /** [地, 水, 火, 风] 0~100 */
  attr: [number, number, number, number];
  /** 捕捉基数 E_T_GET（Df_Ge，见服务端 battle_event.c:3718），越大越好抓 */
  get: number;
  /** 能不能骑：服务端 ridePetTable、同意书新骑宠、补丁 0091 机暴白虎 */
  ride: boolean;
  /** 怎么骑：学会骑乘就能骑 / 要先学同意书 / 只有某几个人物能骑（tools/encounter_table.mjs rideHow） */
  rideNote?: string;
  init: number;
  lvup: number;
  base: [number, number, number, number];
  rank: number;
  zones: PokedexZone[];
  how?: PokedexHow[];
  /** 单机特殊宠，分类见 SPECIAL_KIND_NAMES。 */
  special?: number;
  minTrans?: number;
  deployTrans?: number;
  reward?: { percent: number; trans: number; enemy: number };
}

interface EncounterFile {
  floors: Record<string, EncounterEntry[]>;
  pets: PokedexPet[];
}

const DATA = ENCOUNTER_DATA as unknown as EncounterFile;
const ENCOUNTERS: Record<string, EncounterEntry[]> = DATA.floors ?? (ENCOUNTER_DATA as unknown as Record<string, EncounterEntry[]>);
export const POKEDEX_PETS: PokedexPet[] = DATA.pets ?? [];
interface QuestHabitat {
  entry: EncounterEntry;
  bit: number;
  trans: number;
}
const QUEST_HABITATS = new Map<number, QuestHabitat[]>();
for (const p of POKEDEX_PETS) {
  for (const h of p.how ?? []) {
    if (!h.questId || h.questBit == null || !h.fl) continue;
    const list = QUEST_HABITATS.get(h.fl) ?? [];
    if (!list.some((q) => q.entry.name === p.name && q.entry.gfx === p.gfx)) {
      list.push({
        entry: { name: p.name, gfx: p.gfx, lvMin: 1, lvMax: 1 },
        bit: h.questBit,
        trans: Math.max(p.minTrans ?? 0, h.questTrans ?? 0),
      });
      QUEST_HABITATS.set(h.fl, list);
    }
  }
}
function catchTemplate(name: string, gfx: number) {
  return POKEDEX_PETS.find(p => p.name === name && p.gfx === gfx) ?? POKEDEX_PETS.find(p => p.name === name);
}

/** 图鉴「特殊宠」页签的分类（0 = 普通宠），不影响放生。
 */
export const SPECIAL_KIND_NAMES = ['', '前期野外少见', '任务捕捉', '神社积分抽奖', '', '只在特殊地图出现', '野外遇不到'];
export function specialKind(p: PokedexPet): number {
  if (p.special) return p.special;
  if (!p.zones.length) return 6;
  return p.zones.every((z) => specialFloors.has(z.fl)) ? 5 : 0;
}

/**
 * 估一次捕捉成功率（%），照服务端 battle_event.c BATTLE_CaptureCheck，旧服无预览时用原版公式。
 * 敌人敏捷看不到，按 0 算（偏乐观一点点）；捕捉基数取图鉴（enemybase E_T_GET），查不到按 30。
 */
export function estimateCatch(o: { name: string; gfx: number; hp: number; maxHp: number; level: number; sleep: boolean },
  me: { level: number; quick: number; charm: number; luck: number }): number {
  const base = POKEDEX_PETS.find((p) => p.name === o.name && p.gfx === o.gfx)?.get ?? POKEDEX_PETS.find((p) => p.gfx === o.gfx)?.get ?? 30;
  const maxHp = Math.max(1, o.maxHp);
  const hpTerm = 10 - (o.hp * o.hp) / maxHp;
  const lvTerm = me.level / 2 - o.level / 2;
  const dexTerm = me.quick / 15;
  let v = (hpTerm + lvTerm + dexTerm + base + me.luck) * me.charm / 50;
  if (o.sleep) v += 15;
  return Math.max(0, Math.min(98, Math.ceil(v) - 1));
}
const stages = [
  { id:'m170', turn:3 },
  { id:'lr188', turn:6 },
].map(s => ({ ...s, bit: exploration.findIndex(q => q.id === s.id) }));
const releaseLabels = ['全部保留', '放生孱弱', '放生普通及以下'];

export function filterLimit(turn: number, bits: number[]) {
  let limit = 0;
  for (const { turn: need, bit } of stages) {
    if (turn < need || bit < 0 || !(bits[Math.floor(bit / 30)] & (1 << (bit % 30)))) break;
    limit++;
  }
  return limit;
}
const KEY_ON = 'sa.autoCatch1';
const KEY_TARGETS = 'sa.autoCatchTargets';
const KEY_NEW = 'sa.autoCatchNew';   // 「点亮图鉴」沿用原来「只捉新宠」的存档
const KEY_TRAIN = 'sa.autoCatchTrain';

let on = false;
/** 点亮图鉴：没勾的宠里图鉴没有的就抓（不管等级），记进图鉴后放生 */
let dex = false;
/** 勾了的宠里标成「培养」的（只抓 1 级）；没在这里的是「任务」（随便几级） */
const train = new Set<string>();
/** 本场只为图鉴出手的目标，同时核对名字、图号和等级。 */
const dexTries = new Set<string>();
/** 图鉴里有没有这只（main.ts 接到 PokedexWindow.hasKey）；你和伙伴身上出现过的都算有 */
let caughtCheck: (name: string, gfx: number) => boolean = () => false;
const targets = new Set<string>();
// 本次点亮图鉴期间，明确取消的目标不能马上又被图鉴策略选中。
const skipped = new Set<string>();
const listeners: (() => void)[] = [];

try { on = localStorage.getItem(skey(KEY_ON)) === '1'; } catch { /* 无痕模式 */ }
try { dex = localStorage.getItem(skey(KEY_NEW)) === '1'; } catch { /* 无痕模式 */ }
try {
  const raw = localStorage.getItem(skey(KEY_TARGETS));
  if (raw) {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) for (const k of arr) if (typeof k === 'string' && k.includes('|')) targets.add(k);
  }
  const tr = localStorage.getItem(skey(KEY_TRAIN));
  if (tr) { const arr = JSON.parse(tr); if (Array.isArray(arr)) for (const k of arr) if (typeof k === 'string') train.add(k); }
  // 旧存档（简化前）勾过的：任务要用的算「任务」，别的算「培养」
  else for (const k of targets) if (!QUEST_PETS.has(k.split('|')[0])) train.add(k);
} catch { /* 无痕模式或旧数据损坏 */ }

function notify() { for (const f of listeners) f(); }
function saveTargets() {
  for (const k of [...train]) if (!targets.has(k)) train.delete(k);
  try { localStorage.setItem(skey(KEY_TARGETS), JSON.stringify([...targets])); localStorage.setItem(skey(KEY_TRAIN), JSON.stringify([...train])); } catch { /* 无痕模式 */ }
  notify();
}

export const targetKey = (name: string, gfx: number) => `${legacyPetName(name, gfx)}|${gfx}`;

export const autoCatch = {
  getTrans: () => 0 as number,
  orderTarget: (_name:string,_gfx:number) => false as boolean,
  catchTarget(name:string,gfx:number) { return this.hasTarget(name,gfx) || this.orderTarget(name,gfx); },
  hunt: [] as number[],
  progress: [] as number[],
  get limit() { return filterLimit(this.getTrans(), this.progress); },
  get filter(): number {
    try {
      const n = Number(localStorage.getItem(dexKey('sa.trainFilter')));
      return Number.isInteger(n) && n > 0 && n <= this.limit ? n : 0;
    } catch { return 0; }
  },
  getHabitats: () => 0 as number,
  moonReady: (): boolean => false,
  get on() { return on; },
  set(v: boolean) {
    on = v;
    try { localStorage.setItem(skey(KEY_ON), v ? '1' : '0'); } catch { /* 无痕模式 */ }
    notify();
  },
  get dex() { return dex; },
  setDex(v: boolean) { if (!v) skipped.clear(); dex = v; try { localStorage.setItem(skey(KEY_NEW), v ? '1' : '0'); } catch { /* 无痕模式 */ } notify(); },
  setCaughtCheck(f: (name: string, gfx: number) => boolean) { caughtCheck = f; },
  /** 勾了的这只是「培养」（只抓 1 级）还是「任务」（随便几级） */
  isTrain(name: string, gfx: number) { return train.has(targetKey(name, gfx)) && !this.orderTarget(name,gfx); },
  toggleTrain(name: string, gfx: number) {
    const k = targetKey(name, gfx);
    if (!targets.has(k)) return;
    if (train.has(k)) train.delete(k); else train.add(k);
    saveTargets();
  },
  resetTries() { dexTries.clear(); },
  noteTry(name: string, gfx: number, level: number) {
    const k = targetKey(name, gfx);
    if (dex && !caughtCheck(name, gfx) && !this.catchTarget(name,gfx)) dexTries.add(`${k}|${level}`);
  },
  /** 只处理本场为点亮图鉴新抓的宠。任务表来自 NPC 交宠条件和任务面板。 */
  shouldFree(name: string, gfx: number, level: number): boolean {
    const k = targetKey(name, gfx);
    return dex && level > 1 && dexTries.has(`${k}|${level}`) && !targets.has(k) && !QUEST_PETS.has(name);
  },
  forgetTry(name: string, gfx: number, level: number) { dexTries.delete(`${targetKey(name, gfx)}|${level}`); },
  /** 战斗里这只怪要不要抓：勾了的按「任务 / 培养」；没勾的，点亮图鉴开着且图鉴没有就抓 */
  wants(name: string, gfx: number, level: number) {
    if (name === cargoPet.name && gfx === cargoPet.gfx && level === cargoPet.lvMin)
      return this.hasTarget(name, gfx) && !this.isTrain(name, gfx);
    // 12-17 老板：树（「木」，掉任务道具的怪）一直在抓、一直失败。图鉴只收玩家能当宠物的（服务端标了能抓），图鉴里没有的就不抓
    // 12-17 又一次：「迷路格鲁西斯」（任务怪，模板 551 不能抓）和格鲁西斯同一个造型，原来按造型认就一直去抓。只按名字认
    const pet = catchTemplate(name, gfx);
    if (!pet || (pet.minTrans ?? 0) > this.getTrans()) return false;
    const k = targetKey(name, gfx);
    if (this.orderTarget(name,gfx)) return true;
    if (targets.has(k)) return !train.has(k) || level === 1;
    return dex && !skipped.has(k) && !caughtCheck(name, gfx);
  },
  get targetCount() { return targets.size; },
  hasAnyTarget() { return targets.size > 0; },
  hasTarget(name: string, gfx: number) { return targets.has(targetKey(name, gfx)); },
  /** 战斗里认出是不是勾了的那种宠：同名同图就算 */
  matches(name: string, gfx: number) { return targets.has(targetKey(name, gfx)); },
  toggleTarget(name: string, gfx: number, floor?: number) {
    const k = targetKey(name, gfx);
    if (!targets.has(k)) return this.addTarget(name, gfx, floor);
    if (dex) skipped.add(k);
    targets.delete(k);
    saveTargets();
  },
  /** 图鉴「一键去抓」用：把这只宠加进定向名单（已在名单里就不重复改） */
  addTarget(name: string, gfx: number, floor?: number) {
    const k = targetKey(name, gfx);
    if (!targets.has(k)) {
      skipped.delete(k);
      targets.add(k);
      if (!QUEST_PETS.has(name)) train.add(k);
      saveTargets();
    }
  },
  clearTargets(cancel = false) {
    if (!targets.size) return;
    if (dex && cancel) for (const k of targets) skipped.add(k);
    targets.clear();
    saveTargets();
  },
  /** 某张地图会遇到的可捕捉宠物（来自 tools/encounter_table.mjs 生成的 encounter.json，含已解锁且满足转生的任务补抓点） */
  encountersOf(floor: number): EncounterEntry[] {
    const base = ENCOUNTERS[String(floor)] ?? [];
    const list = floor === 300 ? [cargoPet, ...base] : [...base];
    const habitats = this.getHabitats();
    const trans = this.getTrans();
    if ((floor === 41 || floor === 42) && this.moonReady()) {
      for (const no of floor === 41 ? [149,145] : [146]) {
        const pet = POKEDEX_PETS.find(p => p.no === no);
        if (pet && trans >= (pet.minTrans ?? 0))
          list.push({name:pet.name, gfx:pet.gfx, lvMin:1, lvMax:1});
      }
    }
    for (const q of QUEST_HABITATS.get(floor) ?? []) {
      if ((habitats & (1 << q.bit)) && trans >= q.trans &&
          !list.some((e) => e.name === q.entry.name && e.gfx === q.entry.gfx)) {
        list.push(q.entry);
      }
    }
    return list;
  },
  onChange(f: () => void) { listeners.push(f); },
};

export interface AutoCatchWindowDeps {
  refresh?: () => void;
  currentFloor: () => number;
  floorName: (floor: number) => string;
}

/** 定向抓选宠石框小窗（从动作面板「选要抓的」打开）：列出当前地图可遇到的宠物，多选打勾 */
export class AutoCatchWindow {
  readonly box = document.createElement('div');
  private body = document.createElement('div');
  private deps: AutoCatchWindowDeps;
  private renderedFloor?: number;

  constructor(host: HTMLElement, deps: AutoCatchWindowDeps) {
    this.deps = deps;
    this.box.id = 'autoCatchWin';
    this.box.className = 'panel sk-win';
    this.box.hidden = true;
    const t = document.createElement('div');
    t.className = 'title';
    t.textContent = '选要抓的宠';
    t.dataset.title = '选要抓的宠';
    this.body.className = 'sk-body';
    this.box.append(t, this.body);
    host.appendChild(this.box);
    autoCatch.onChange(() => { if (this.isOpen) this.render(); });
  }

  onOpenChange: (open: boolean) => void = () => {};
  get isOpen() { return !this.box.hidden; }
  open() { this.deps.refresh?.(); claimSlot('right', this.box, () => this.close()); this.box.hidden = false; this.render(); this.onOpenChange(true); }
  close() { if (this.box.hidden) return; this.box.hidden = true; this.renderedFloor = undefined; showBottomLine(''); this.onOpenChange(false); }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  render() {
    const floor = this.deps.currentFloor();
    const mapName = this.deps.floorName(floor) || (floor ? `地图 ${floor}` : '未知地图');
    const list = autoCatch.encountersOf(floor);

    const head = document.createElement('div');
    head.className = 'ac-head';
    head.textContent = `当前地图：${mapName}${list.length ? `（${list.length} 种）` : ''}`;

    const hint = document.createElement('div');
    hint.className = 'ac-hint';
    hint.textContent = floor === 7000 ? '波波顿需肉食性饲料二号（165,173），雷尔胖需专用饲料（83,177）。园长不限等级，请选「任务」。' : '培养只抓 1 级，主角满 5 只停抓。任务不限级，满栏由伙伴代抓。';

    const listEl = document.createElement('div');
    listEl.className = 'ac-list';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'ac-empty';
      empty.textContent = '这张地图没有可捕捉的野怪（到野外地图再选）';
      listEl.appendChild(empty);
    } else {
      for (const e of list) {
        const checked = autoCatch.hasTarget(e.name, e.gfx);
        const row = document.createElement('label');
        row.className = 'ac-row' + (checked ? ' lit' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = checked;
        const turn = catchTemplate(e.name, e.gfx)?.minTrans ?? 0;
        const locked = turn > autoCatch.getTrans();
        cb.disabled = locked && !checked;
        cb.onchange = () => autoCatch.toggleTarget(e.name, e.gfx, floor);
        const nm = document.createElement('span');
        nm.className = 'ac-name';
        nm.textContent = petLabel(e);
        const lv = document.createElement('span');
        lv.className = 'ac-lv';
        lv.textContent = locked ? `需${turn}转` : e.lvMin === e.lvMax ? `Lv${e.lvMin}` : `Lv${e.lvMin}~${e.lvMax}`;
        row.append(cb, nm, lv);
        if (checked) {
          const tr = autoCatch.isTrain(e.name, e.gfx);
          const kind = document.createElement('button');
          kind.type = 'button';
          kind.className = 'sk-opt noskin ac-kind' + (tr ? ' lit' : '');
          kind.textContent = tr ? '培养·1级' : '任务·不限级';
          kind.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); autoCatch.toggleTrain(e.name, e.gfx); };
          row.append(kind);
        }
        row.onpointerenter = () => showBottomLine(locked ? `${e.name}需要人物${turn}转才能捕捉，当前不会自动抓。` : `${e.name}（${lv.textContent}）：勾上就抓，培养满栏停抓，任务满栏由伙伴代抓。右边点一下换「培养」（只抓 1 级）/「任务」（随便几级）。`);
        row.onpointerleave = () => showBottomLine('');
        listEl.appendChild(row);
      }
    }

    const foot = document.createElement('div');
    foot.className = 'ac-foot';
    if (autoCatch.hasAnyTarget()) {
      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'sk-opt noskin';
      clr.textContent = '全不选';
      clr.onclick = () => autoCatch.clearTargets(true);
      clr.onpointerenter = () => showBottomLine('清空所有勾选。');
      clr.onpointerleave = () => showBottomLine('');
      foot.appendChild(clr);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sk-opt noskin aqua';
    close.textContent = '关　闭';
    close.onclick = () => this.close();
    foot.appendChild(close);

    const scrollTop = this.renderedFloor === floor
      ? this.body.querySelector('.ac-list')?.scrollTop ?? 0 : 0;
    const limit = autoCatch.limit;
    const filter = document.createDocumentFragment();
    if (limit > 0) {
      const row = document.createElement('div');
      row.className = 'ac-filter';
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', '培养自动放生');
      const selected = autoCatch.filter;
      for (const [n, label] of releaseLabels.slice(0, limit + 1).entries()) {
        const opt = document.createElement('button');
        opt.type = 'button';
        opt.className = 'sk-opt noskin';
        opt.textContent = label;
        opt.setAttribute('aria-pressed', String(n === selected));
        opt.onclick = () => {
          if (n > autoCatch.limit) return;
          try { localStorage.setItem(dexKey('sa.trainFilter'), String(n)); }
          catch { showBottomLine('无法保存，未更改培养筛选'); }
          this.render();
        };
        row.appendChild(opt);
      }
      const caption = document.createElement('div');
      caption.className = 'ac-head';
      caption.textContent = '培养宠抓到后';
      filter.append(caption, row);
    }
    const [rate, bonus] = autoCatch.hunt;
    const perks = document.createElement('div');
    perks.className = 'ac-hint';
    perks.hidden = !(rate > 100 || bonus > 0);
    perks.textContent = '普通野外 · ' + [rate > 100 && `1级权重 ×${rate / 100}`, bonus > 0 && `捕捉 +${bonus}%`].filter(Boolean).join(' · ');
    this.body.replaceChildren(head, perks, hint, filter, listEl, foot);
    this.renderedFloor = floor;
    listEl.scrollTop = scrollTop;
  }
}
