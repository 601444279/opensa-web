import { manors } from './manors.ts';
import { petLabel } from './pet_label.ts';
// 宠物图鉴石框窗（12-11 老板方案：底部「相簿」直接改成宠物图鉴）。
// 功能：
//   - 分类页签（全部 / 地水火风 / 可骑 / 野外可抓 / 特殊宠（老板个人设置，开关关着就没有）/ 已获取）+ 名字搜索；
//   - 未见过的宠物保留剪影和名字，见过解锁资料，获得过才点亮；
//   - 详情：动态大图、名字、地水火风属性条、可否骑乘和怎么骑（tools/encounter_table.mjs rideHow）、捕捉难度（enemybase E_T_GET / battle_event.c:3718）、
//     模板参考成长（复用 ui/petgrowth.ts refGrowth）、出现地区列表（区域名、等级、机率、「前往」钮）；
//   - 一键去抓：点「前往」用任务引导同套自动走路走到区域中心，同时自动把这只宠加进定向捉宠名单（ui/auto_catch.ts），
//     可选勾选「到了自动开原地遇敌」（默认关）。
//   - 正式服图鉴按账号和角色同步，本机保留副本。
import { skey, dexKey } from '../store.ts';
import { collection, circuitIds } from './collection.ts';
import { WIN, type Circuit, type ServerWindow } from '../net/session.ts';
import type { Item, Pet } from '../net/status.ts';
import { claimSlot, showBottomLine } from './skin.ts';
import { attrBars, ATTR_COLORS } from './bars.ts';
import { SpritePreview } from './charmake.ts';
import { loadSpr, PET_PREVIEW_DIR, PET_PREVIEW_DIRS, pickPreviewSeq } from '../sprites.ts';
import { iconUrl, bindPreviewTurn } from './panels.ts';
import { growthTier, refGrowth, totalGrowth, type PetBase } from './petgrowth.ts';
import { autoCatch, targetKey, POKEDEX_PETS, specialKind, SPECIAL_KIND_NAMES, type PokedexPet, type PokedexZone, type PokedexHow } from './auto_catch.ts';

if (typeof document !== 'undefined' && !(globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node) {
  // @ts-expect-error -- 独立 CSS 由 Vite 打包加载，Node 单测环境跳过
  void import('./pokedex.css');
}

const dexAliases = new Map([
  ['蓝暴', '左迪洛斯'], ['佐迪洛斯', '左迪洛斯'],
  ['萨多金格', '多萨金格'], ['薩多金格', '多萨金格'],
  ['艾德摩米', '艾尔摩米'], ['卡芙娜', '卡芙丽'],
]);

type TabKey = 'all' | 'earth' | 'water' | 'fire' | 'wind' | 'ride' | 'wild' | 'special' | 'caught' | 'fav' | 'manor';

function hasSpecialPets() { return POKEDEX_PETS.some((p) => specialKind(p)); }

const TABS: { key: TabKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'earth', label: '地' },
  { key: 'water', label: '水' },
  { key: 'fire', label: '火' },
  { key: 'wind', label: '风' },
  { key: 'ride', label: '可骑' },
  { key: 'wild', label: '可抓' },
  // 12-17 老板：特殊宠单独一类，跟自动捉宠同一套判定（auto_catch.ts specialKind）：老板设的 38 只 + 只在特殊地图出现的 + 野外遇不到的
  ...(hasSpecialPets() ? [{ key: 'special' as TabKey, label: '特殊宠' }] : []),
  { key: 'caught', label: '已亮' },
  { key: 'fav', label: '收藏' },
  { key: 'manor', label: '庄园坐骑' },
];

const PET_BY_KEY = new Map(POKEDEX_PETS.map(p => [targetKey(p.name, p.gfx), p]));
const KEY_CAUGHT = 'sa.pokedexCaught';
/** 战斗见过只解锁资料，领奖和自动捕捉都看获得记录。 */
// 存档位置 442～449 保留给已移除的八种宠物，狗年兽从 450 开始。
function dexRecorded(words: readonly number[], index: number) {
  const bit = index < 442 ? index : index + 8;
  return !!(words[Math.floor(bit / 31)] & (1 << (bit % 31)));
}

const KEY_SEEN = 'sa.pokedexSeen';
/** 图鉴收藏（按角色隔离持久化）。 */
const KEY_FAV = 'sa.pokedexFav';

/**
 * 大象（玛恩摩洛斯/玛摩那斯/玛恩摩/恩摩摩）与金雷龙（斯天多斯及同区雷龙）部分遇敌区矩形中心
 * 落在山体、礁石或障碍物上，超过寻路落点容差导致不可达。
 * 映射表基于服务端真实地图与 encount.txt 校验，替换为同遇敌区且可走可遇敌的连通点。
 */
const SAFE_ZONE_TARGETS = new Map<string, readonly [number, number]>([
  ['32018:30,30', [24, 31]], // 漆黑 18 楼全层同一遇敌区，中心是墙。
  // 布伊（含 1 级）及同区宠物：萨伊那斯（fl=100）霍特尔村附近
  ['100:623,178', [608, 208]], // enc=38 (547,115)-(699,241), 原 (623,178) 落在霍特尔村外景围墙内（唯一缺口 622,190~197 全为进村传送门）不可达 -> (608,208) 开阔陆地且仍在 enc=38 内
  // 大象系：吉鲁岛（fl=300）
  ['300:137,56', [143, 58]],   // enc=378 (112,37)-(162,74), 原 tile=69 礁石 -> tile=4506 开阔陆地
  ['300:123,232', [100, 232]], // enc=607 (55,197)-(190,267), 原 tile=60 山体正中 -> tile=4591 开阔陆地
  // 大象系：吉鲁采石场（fl=31901/31903/31904/31906/31907）
  ['31901:40,40', [37, 40]],   // enc=367, 原 obj=2 -> tile=4012
  ['31903:40,40', [45, 38]],   // enc=369, 原 tile=63 -> tile=4002
  ['31904:30,35', [34, 34]],   // enc=370, 原 tile=63 obj=15003 -> tile=4007
  ['31906:30,30', [30, 34]],   // enc=372, 原 obj=2 -> tile=4004
  ['31907:30,25', [26, 25]],   // enc=373, 原 obj=11109 -> tile=4006
  // 金雷龙及同区雷龙：五十年前波拉岛（fl=500）与波拉山谷/洞窟（fl=5501/5507/5510）
  ['500:548,515', [536, 499]], // enc=652 (481,409)-(614,621), 原 tile=64 山体正中 -> tile=158 开阔陆地
  ['5507:51,51', [51, 46]],    // enc=648 (1,1)-(100,100), 原 tile=64 山壁 -> tile=404 开阔陆地
  ['5507:44,24', [44, 20]],    // enc=658 (41,20)-(47,27), 原 obj=13016 障碍物 -> tile=2019 通道可走
  ['5501:31,31', [31, 29]],    // enc=640, 原 obj=32 -> tile=4000
  ['5510:30,30', [28, 28]],    // enc=651, 原 obj=2 -> tile=4202
]);

export function resolveZoneTarget(z: PokedexZone): PokedexZone {
  const fixed = SAFE_ZONE_TARGETS.get(`${z.fl}:${z.x},${z.y}`);
  return fixed ? { ...z, x: fixed[0], y: fixed[1] } : z;
}

export function favoriteStorageKey(character: string): string {
  const byRole = dexKey(KEY_FAV);
  if (byRole !== skey(KEY_FAV)) return byRole;
  return character ? skey(`${KEY_FAV}.${character}`) : '';
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** 捕捉难度粗分（按服务端 enemybase E_T_GET / Df_Ge，见 battle_event.c:3718；越高越容易抓） */
function catchDifficulty(get: number): { label: string; cls: string; tip: string } {
  if (get >= 5) return { label: '易', cls: 'easy', tip: `捕捉基数 ${get}（容易抓）` };
  if (get >= 0) return { label: '中', cls: 'mid', tip: `捕捉基数 ${get}（一般难度，建议压血/催眠）` };
  return { label: '难', cls: 'hard', tip: `捕捉基数 ${get}（较难抓，建议压低血量+催眠/高魅力）` };
}

/** 主属性索引（地0 水1 火2 风3，全 0 返回 -1） */
function mainAttrIndex(attr: [number, number, number, number]): number {
  let best = -1, bestV = 0;
  for (let i = 0; i < 4; i++) {
    if (attr[i] > bestV) { bestV = attr[i]; best = i; }
  }
  return best;
}

/** 是否属于某个属性页签：该项 >= 50 或等于最高项（且 > 0） */
function matchesAttr(attr: [number, number, number, number], idx: number): boolean {
  const v = attr[idx];
  if (v <= 0) return false;
  const max = Math.max(attr[0], attr[1], attr[2], attr[3]);
  return v >= 50 || v === max;
}

// 融合蛋使用亲本成长点和技能，不能按普通宠模板计算均评。
function fusionOnly(p: PokedexPet) {
  return !p.zones.length && !!p.how?.length && p.how.every(h => h.source === '宠物融合');
}

/** 每级平均成长和总评（复用 petgrowth.ts refGrowth 与总评公式 攻 + 防 + 敏，血量单列） */
let growthScores: number[] | undefined;
function growthSummary(p: PokedexPet): { avg: number[]; score: number } | null {
  if (fusionOnly(p) || !p.init || !p.base.some((x) => x > 0)) return null;
  const b: PetBase = { no: p.no, name: p.name, gfx: p.gfx, init: p.init, lvup: p.lvup, base: p.base, rank: p.rank };
  const ref = refGrowth(b, p.rank);
  const avg = ref.avg;
  const score = totalGrowth(avg);
  return { avg, score };
}

// 门槛与图鉴说明由 tools/encounter_table.mjs 同步生成。
export const DEX_REWARDS = POKEDEX_PETS.flatMap(p => p.reward ? [{ name: p.name, gfx: p.gfx, ...p.reward }] : [])
  .sort((a, b) => a.percent - b.percent);
const KEY_REWARD = 'sa.dexReward';
// 0137 的 15478～15481 按此顺序写入角色存档。旧奖励保留，缺少新独占宠时可补领。
const replacement = new Map([['特洛可斯', '奇卡洛斯'], ['艾斯坦', '艾迪希洛'], ['柏洛德', '查洛奇斯'], ['雷比特', '奇朋洛依']]);
// 旧档按原档位抵扣，保留实际领到的宠物名和头像。
const oldReward = new Map([['鲁贝莱欧', '布伊酷'], ['贝里莱欧', '布里萨尔'], ['多帕莱欧', '怀沃夫']]);

// 0198 的档位按存档位序排列，前四位兼容 0137。
const awardIds = [15478,15479,15480,15481,15414,15422,15159,15163,15169,15473,15474,15475,15443,15444,15434,15435];
function confirmedAwards(mask = 0) {
  return DEX_REWARDS.filter(r => awardIds.some((id, i) => id === r.enemy && (mask & (1 << i))));
}

export class PokedexWindow {
  readonly box: HTMLDivElement;
  private body: HTMLDivElement;
  private tabBar = el('div', 'px-tabs');
  private searchInput = document.createElement('input');
  private progressEl = el('button', 'px-prog noskin');
  private rewardToggle = el('button', 'px-switch noskin');
  private rewardTitle = el('b', 'px-reward-title', '图鉴奖励');
  private rewardHint = el('span', 'px-hint');
  private rewardEl = el('div', 'px-reward');
  private claiming?: { enemy: number };
  claimFailed(reason: string) {
    if (!this.claiming) return;
    this.claiming = undefined;
    this.refreshRewards();
    showBottomLine(reason === 'progress' ? '角色存档尚未核实收集数量或转数，请核对图鉴进度' :
      reason === 'busy' ? '请先结束战斗或交易，并留一个宠物空位' : '宠物未到账，请稍后重试');
  }
  /** 领图鉴奖励：返回 false 表示没发出去（宠物栏满、不在线），原因自己提示 */
  onClaim: (enemy: number) => boolean = () => false;
  /** 现在几转 */
  getManor = () => ({ mask: 0, level: 0 });
  onManor: (m: typeof manors[number]) => void = () => {};
  private selectedManor = -1;
  getTrans: () => number = () => 0;
  isPure80() { return false; }
  private listEl = el('div', 'px-list');
  private detailEl = el('div', 'px-detail');
  private tab: TabKey = 'all';
  private query = '';
  private selectedKey = '';
  private autoIdle = false;
  private caught = new Set<string>();
  private seen = new Set<string>();
  private favorites = new Set<string>();
  private character = '';
  private io: IntersectionObserver | null = null;
  private previews = new Map<HTMLElement, SpritePreview>();
  private rowByKey = new Map<string, { row: HTMLElement; img: HTMLElement; got: boolean; known: boolean; fav: boolean }>();

  onOpenChange: (open: boolean) => void = () => {};
  /** 一键去抓回调：走到区域中心，autoIdle 为 true 时到了自动开原地遇敌 */
  onGoCatch: (pet: PokedexPet, zone: PokedexZone, autoIdle: boolean) => void = () => {};
  /** 「其它获得方式」的带路：只走过去，不开自动抓 */
  onGoPlace: (how: PokedexHow) => void = () => {};

  private rewardKey = '';
  private earned = new Set<string>();
  onRewardReady: (ready: boolean) => void = () => {};
  private lastTrans = -1;
  refreshRewards(transOnly = false) {
    if (transOnly && this.lastTrans === this.getTrans()) return;
    if (this.lastTrans >= 0 && this.getTrans() > this.lastTrans) {
      const c = this.progress();
      const added = c.groups.filter(g => g.added.length).map(g => g.name + ' ' + g.added.length);
      if (added.length) showBottomLine(this.getTrans() + '转新增途径 · ' + added.join('、') + '（相簿查看）');
    }
    const changed = this.lastTrans !== this.getTrans();
    this.lastTrans = this.getTrans();
    if (changed && this.isOpen) this.renderList();
    this.renderReward(POKEDEX_PETS.filter(p => this.isLit(p)).length);
  }

  // 登录账号时还没选角色。同步完成再读档，避免继续用空角色名下的旧图鉴。
  bindCharacter(character: string) {
    this.claiming = undefined;
    this.circuit = undefined;
    this.character = character;
    this.caught.clear();
    this.seen.clear();
    this.favorites.clear();
    this.earned.clear();
    this.rewardKey = skey(KEY_REWARD + '.' + character);
    try {
      // 旧版没有按角色分开，首次进入时只迁给当前角色。
      const old = localStorage.getItem(skey(KEY_REWARD));
      if (old && !localStorage.getItem(this.rewardKey)) {
        localStorage.setItem(this.rewardKey, old);
        localStorage.removeItem(skey(KEY_REWARD));
      }
      // 旧 .earned 包含仅靠见过达标的档位。未领奖资格按获得数重新累计，已领记录沿用原键。
      this.earned = new Set(JSON.parse(localStorage.getItem(this.rewardKey + '.earnedCaught') ?? '[]'));
      for (const [name, oldName] of [...oldReward, ...replacement]) if (this.earned.delete(oldName)) this.earned.add(name);
    } catch { /* 无痕模式 */ }
    this.loadCaught();
    this.loadFavorites();
    if (this.box && this.isOpen) this.render();
  }

  constructor(host: HTMLElement, character: string) {
    if (character) this.bindCharacter(character);
    this.box = el('div', 'panel sk-win');
    this.box.id = 'pokedexWin';
    this.box.hidden = true;

    // 标题用原版“相簿”木牌（底部钮就叫相簿；12-15 老板：图鉴要跟我们的窗口一个样子）
    const title = el('div', 'px-title', '相簿');

    this.body = el('div', 'sk-body');

    // 顶部筛选区：分类页签 + 搜索 + 进度
    const top = el('div', 'px-top');
    const bar = el('div', 'px-bar');
    this.searchInput.type = 'search';
    this.searchInput.className = 'px-search';
    this.searchInput.placeholder = '搜索宠物名或编号';
    this.searchInput.oninput = () => {
      this.detailEl.scrollTop = 0;
      this.query = this.searchInput.value.trim().toLowerCase();
      this.renderList();
    };
    this.progressEl.onclick = () => this.showProgress('全部缺宠');
    this.rewardToggle.type = 'button';
    this.rewardToggle.onclick = () => this.showRewards(!this.box.classList.contains('reward-page'));
    bar.append(this.searchInput, this.rewardTitle, this.progressEl, this.rewardToggle);
    top.append(bar, this.tabBar, this.rewardHint);

    // 主体：左列表 + 右详情
    const main = el('div', 'px-main');
    main.append(this.listEl, this.detailEl);

    // 底部栏：到了自动开原地遇敌勾选 + 关闭钮
    const foot = el('div', 'px-foot');
    const autoWrap = el('label', 'px-autoidle');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = this.autoIdle;
    cb.onchange = () => { this.autoIdle = cb.checked; };
    autoWrap.append(cb, el('span', '', '到了自动开原地遇敌'));
    autoWrap.onpointerenter = () => showBottomLine('勾上后，点区域「前往」到达目的地会自动开启原地遇敌。');
    autoWrap.onpointerleave = () => showBottomLine('');

    const close = el('button', 'px-close noskin', '关闭');
    close.type = 'button';
    close.onclick = () => this.close();
    foot.append(autoWrap, close);

    const progress = el('div', 'px-main px-collection');
    progress.append(this.sources, this.missing);
    this.body.append(top, main, this.rewardEl, progress);
    this.box.append(title, this.body, foot);
    host.appendChild(this.box);

    // 列表、详情和奖励页共用可见性判断，滚出视口就释放动画。
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const slot = entry.target as HTMLElement;
          if (entry.isIntersecting && this.isOpen && slot.isConnected) this.playIcon(slot);
          else this.stopIcon(slot);
        }
      });
    }
  }

  private loadCaught() {
    try {
      const raw = localStorage.getItem(dexKey(KEY_CAUGHT));
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const k of arr) if (typeof k === 'string') this.caught.add(k);
        }
      }
      const rs = localStorage.getItem(dexKey(KEY_SEEN));
      const arr2 = rs ? JSON.parse(rs) : [];
      if (Array.isArray(arr2)) for (const k of arr2) if (typeof k === 'string') this.seen.add(k);
    } catch { /* 无痕模式或旧数据 */ }
  }

  private saveCaught() {
    try {
      localStorage.setItem(dexKey(KEY_CAUGHT), JSON.stringify([...this.caught]));
    } catch { /* 无痕模式 */ }
  }

  private loadFavorites() {
    const key = favoriteStorageKey(this.character);
    if (!key) return;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        for (const k of arr) if (typeof k === 'string') this.favorites.add(k);
      }
    } catch { /* 无痕模式或旧数据 */ }
  }

  private saveFavorites() {
    const key = favoriteStorageKey(this.character);
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify([...this.favorites]));
    } catch { /* 无痕模式 */ }
  }

  isFavorite(p: PokedexPet): boolean {
    return this.favorites.has(targetKey(p.name, p.gfx));
  }

  toggleFavorite(p: PokedexPet): boolean {
    const k = targetKey(p.name, p.gfx);
    const next = !this.favorites.has(k);
    if (next) this.favorites.add(k);
    else this.favorites.delete(k);
    this.saveFavorites();
    if (this.box && this.isOpen) this.renderList();
    return next;
  }

  /** 把当前身上的宠物记为“已获取过”（按 name|gfx 和 petId 双保险） */
  recordPets(pets: (Pet | null)[]) {
    let changed = false;
    for (const p of pets) {
      if (!p) continue;
      if (p.name && p.gfx) {
        const k = targetKey(p.name, p.gfx);
        if (!this.caught.has(k)) { this.caught.add(k); changed = true; }
      }
      if (p.petId) {
        const ik = `id:${p.petId}`;
        if (!this.caught.has(ik)) { this.caught.add(ik); changed = true; }
      }
    }
    if (changed) {
      this.saveCaught();
      if (this.isOpen) this.render(); else this.refreshRewards();
    }
  }

  /** 战斗里见到的单位（敌我都算，名字+图号对得上图鉴的才记） */
  recordSeen(units: { name: string; gfx: number }[]) {
    let changed = false;
    for (const u of units) {
      if (!u.name || !u.gfx) continue;
      const k = targetKey(u.name, u.gfx);
      if (this.seen.has(k) || !PET_BY_KEY.has(k)) continue;
      this.seen.add(k); changed = true;
    }
    if (!changed) return;
    try { localStorage.setItem(dexKey(KEY_SEEN), JSON.stringify([...this.seen])); } catch { /* 无痕模式 */ }
    if (this.isOpen) this.renderList();
  }

  isLit(p: PokedexPet): boolean { return this.isCaught(p); }

  private known(p: PokedexPet): boolean {
    return this.isLit(p) || this.seen.has(targetKey(p.name, p.gfx));
  }

  hasKey(name: string, gfx: number): boolean {
    const p = PET_BY_KEY.get(targetKey(name, gfx));
    return p ? this.isLit(p) : this.caught.has(targetKey(name, gfx));
  }

  isCaught(p: PokedexPet): boolean {
    return this.caught.has(targetKey(p.name, p.gfx)) || this.caught.has(`id:${p.no}`);
  }

  get isOpen() { return !this.box.hidden; }
  private showProgress(source: string) {
    this.source = source;
    this.sources.scrollTop = this.missing.scrollTop = 0;
    this.box.classList.add('progress-page');
    this.showRewards(true);
    this.sources.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  openGuide(source: string) {
    this.query = this.searchInput.value = '';
    this.tab = source === '野外' ? 'wild' : 'all';
    this.open();
    if (source === '图鉴奖励') this.showRewards(true);
    else if (source !== '野外') this.showProgress(source);
  }
  openManors() {
    this.query = this.searchInput.value = '';
    this.tab = 'manor';
    this.selectedManor = -1;
    this.open();
  }
  openRide() {
    this.query = this.searchInput.value = '';
    this.tab = 'ride';
    this.detailEl.scrollTop = 0;
    this.open();
  }
  handle(w: ServerWindow): boolean {
    if (w.type !== WIN.SHOWRIDEPET) return false;
    this.openRide();
    return true;
  }
  open() {
    claimSlot('left', this.box, () => this.close());
    this.box.classList.remove('reward-page', 'progress-page');
    this.box.hidden = false;
    this.render();
    this.onOpenChange(true);
  }
  escape() {
    if (this.box.classList.contains('reward-page')) this.showRewards(false);
    else this.close();
  }
  close() {
    if (this.box.hidden) return;
    this.box.hidden = true;
    this.io?.disconnect();
    for (const slot of this.previews.keys()) this.stopIcon(slot);
    showBottomLine('');
    this.onOpenChange(false);
  }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  private filtered(): PokedexPet[] {
    const q = dexAliases.get(this.query) ?? this.query;
    const out = POKEDEX_PETS.filter((p) => {
      if (q && !petLabel(p).toLowerCase().includes(q) && !String(p.no).includes(q)) return false;
      switch (this.tab) {
        case 'earth': return matchesAttr(p.attr, 0);
        case 'water': return matchesAttr(p.attr, 1);
        case 'fire': return matchesAttr(p.attr, 2);
        case 'wind': return matchesAttr(p.attr, 3);
        case 'ride': return p.ride;
        case 'wild': return p.zones.length > 0;
        case 'special': return specialKind(p) > 0;
        case 'caught': return this.isLit(p);
        case 'fav': return this.isFavorite(p);
        default: return true;
      }
    });
    const firstTrans = (p: PokedexPet) => {
      const turn = Math.min(p.minTrans ?? 7, ...(p.how ?? []).map(h => h.trans ?? 7));
      return turn === 7 && p.special ? 0 : turn;
    };
    return this.tab === 'special' ? out.sort((a, b) => firstTrans(a) - firstTrans(b) || a.no - b.no) : out;
  }

  render() {
    // 1. 分类页签
    this.tabBar.replaceChildren(...TABS.map((t) => {
      const b = el('button', 'px-tab noskin' + (this.tab === t.key ? ' on' : ''), t.label);
      b.type = 'button';
      b.onclick = () => {
        if (this.tab === t.key) return;
        if (this.tab === 'manor' || t.key === 'manor') this.query = this.searchInput.value = '';
        this.tab = t.key;
        this.detailEl.scrollTop = 0;
        this.render();
      };
      return b;
    }));

    // 2. 收集进度
    let caughtCount = 0;
    for (const p of POKEDEX_PETS) if (this.isLit(p)) caughtCount++;
    const percent = 100 * caughtCount / POKEDEX_PETS.length;
    this.progressEl.textContent = `收集进度 ▸ 点亮 ${caughtCount} / ${POKEDEX_PETS.length}　${Math.floor(percent)}%`;
    this.progressEl.style.setProperty('--lit', percent + '%');
    this.renderReward(caughtCount);

    this.renderList();
  }

  private rememberEarned(lit: number) {
    const before = this.earned.size;
    for (const r of DEX_REWARDS) {
      if (this.getTrans() >= r.trans && lit * 100 >= POKEDEX_PETS.length * r.percent) this.earned.add(r.name);
    }
    if (this.earned.size !== before) {
      try { localStorage.setItem(this.rewardKey + '.earnedCaught', JSON.stringify([...this.earned])); } catch { /* 无痕模式 */ }
    }
  }

  getItems: () => (Item | null)[] = () => [];
  requestCollection = () => {};
  private circuit?: Circuit;
  private habitats?: number;
  private source = '全部缺宠';
  private sources = el('div', 'px-list');
  private missing = el('div', 'px-detail');

  syncCollection(flags?: number, state?: Circuit) {
    const dexChanged = this.circuit?.dexSeen?.join() !== state?.dexSeen?.join();
    if (!dexChanged && !this.claiming && this.habitats === flags && this.circuit?.seen === state?.seen && this.circuit?.pity === state?.pity &&
        this.circuit?.dexAwards === state?.dexAwards && this.circuit?.cardState === state?.cardState && this.circuit?.points === state?.points && this.circuit?.village === state?.village) return;
    const confirmed = this.claiming && confirmedAwards(state?.dexAwards).some(r => r.enemy === this.claiming?.enemy);
    if (confirmed) this.claiming = undefined;
    const awardsChanged = dexChanged || confirmed || this.circuit?.dexAwards !== state?.dexAwards;
    this.habitats = flags;
    this.circuit = state;
    if (state) {
      let changed = false;
      if (dexChanged && state.dexSeen) {
        POKEDEX_PETS.forEach((pet, i) => {
          if (!dexRecorded(state.dexSeen!, i)) return;
          const key = 'id:' + pet.no;
          if (!this.caught.has(key)) { this.caught.add(key); changed = true; }
        });
      }
      for (const r of confirmedAwards(state.dexAwards)) {
        const key = targetKey(r.name, r.gfx);
        if (!this.caught.has(key)) { this.caught.add(key); changed = true; }
      }
      circuitIds.forEach((id, i) => {
        const key = 'id:' + id;
        if ((state.seen & (1 << i)) && !this.caught.has(key)) {
          this.caught.add(key);
          changed = true;
        }
      });
      if (changed) {
        this.saveCaught();
        if (this.isOpen) this.render(); else this.refreshRewards();
        return;
      }
    }
    if (awardsChanged) this.refreshRewards();
    else this.refreshCollection();
  }

  private progress() {
    return collection(this.getTrans(), p => this.isLit(p), this.getItems(), this.circuit);
  }


  refreshCollection() {
    if (!this.isOpen || !this.box.classList.contains('progress-page')) return;
    const c = this.progress();
    const t = c.total;
    this.rewardTitle.textContent = this.getTrans() + '转 · 收集进度 ' + t.count + '/' + t.pets.length;
    this.rewardHint.textContent = c.summary();
    const left = this.sources.scrollTop, top = this.missing.scrollTop;
    const rows = [t, ...c.groups];
    const current = rows.find(g => g.name === this.source) ?? t;
    this.sources.replaceChildren(...rows.map(g => {
      const b = el('button', 'px-item noskin' + (g === current ? ' on' : ''));
      b.append(el('span', '', g.name), el('span', g.missing.length ? '' : g.pets.length ? 'px-gotmark' : 'px-no', g.status));
      b.onclick = () => {
        this.source = g.name;
        this.missing.scrollTop = 0;
        this.refreshCollection();
      };
      return b;
    }));
    this.sources.scrollTop = left;
    const pointsPool = current.name === '神社积分抽奖';
    const detail = this.missing;
    detail.replaceChildren(el('b', 'px-sec-t', current.name + ' · ' + (current.missing.length ? '还缺 ' + current.missing.length + ' 种' : current.status)));
    if (current.name === '来吉卡') {
      const state = this.circuit?.cardState;
      if (this.getTrans() < 6) detail.append(el('div', 'px-grow', '通用卡含补给、宠物和装备。按转数与等级开放，10抽至少非日用、50抽至少稀有、300抽极品。各留一个空宠位和背包位。'));
      else detail.append(el('div', 'px-grow', '普通抽取七成宠物、三成装备，各留一个空位。装备不重置宠物保底。' + (this.getTrans() ? '抽到宠物时，通用卡本转 70%、往转 30%。' : '零转宠物只抽本转。') +
        '本角色连重 4 次，有缺宠时下张优先补本转。' +
        (state == null ? '' : '已连重 ' + ((state >> 9) & 7) + ' 次。')));
      if (this.getTrans() >= 5 && state != null && !(state & 524288))
        detail.append(el('div', 'px-muted', '尼克斯的恋爱任选一个结局，五转100级起在探索奖励领萨法莱欧，再用来吉卡补抽。'));
      if (!this.isPure80() && this.getTrans() >= 4 && state != null && !(state & 262144))
        detail.append(el('div', 'px-muted', '交齐蛇王的三份协议，四转100级起在探索奖励领贝路卡，再用来吉卡补抽。'));
      if (this.getTrans() >= 3 && state != null && !(state & 131072))
        detail.append(el('div', 'px-muted', '三转100级起完成皮尔克的碧绿海藻，领取查洛奇斯后开放来吉卡补抽。'));
      if (this.getTrans() >= 2 && state != null && !(state & 65536))
        detail.append(el('div', 'px-muted', '二转80级起完成猎宠者的毒蛇肉，领取伊古雷后开放来吉卡补抽。'));
      if (this.getTrans() >= 3 && state != null && !(state & 8192))
        detail.append(el('div', 'px-muted', '弗丽露需先完成中秋任务并持斧捕获，之后可用通用来吉卡补抽。'));
      if (this.getTrans() >= 6 && state != null && !(state & 4096))
        detail.append(el('div', 'px-muted', '曾获得「很钝的斧」后，永久增加萨德迪比和萨德斯凯。'));
    }
    if (current === t) {
      detail.append(el('div', 'px-grow', '按转数统计，同种只算一次。任务、道具和等级条件见各途径。'));
      if (!this.circuit?.village) detail.append(el('div', 'px-muted', '出生村未同步，前四转轮换赠宠暂不计入。'));
    }
    if (pointsPool && !this.isPure80() && this.getTrans() >= 6 && !((this.circuit?.seen ?? 0) & (1<<27)))
      detail.append(el('div','px-muted','月宫营救嫦娥，找后羿领取怀沃夫后开放积分补抽。'));
    if (pointsPool) detail.append(el('div', 'px-grow', this.getTrans() < 6 ? '神社（62,92）20积分一抽，和通用卡分开保底。进度见神社。' : '萨村签到领积分，到神社（62,92）20分一抽。按本角色记录补缺，最多5抽获得新宠或新装备，直到当前转数集齐。'));
    const added = new Set(current.added);
    for (const p of [...added, ...current.missing.filter(p => !added.has(p))]) {
      const routes = current.open.filter(r => r.pet === p);
      const row = el('div', 'px-sec');
      row.append(el('b', 'px-sec-t', petLabel(p) + '　#' + p.no + (added.has(p) ? ' · 本转新增' : '')));
      if (current === t) {
        row.append(el('div', 'px-grow', [...new Set(routes.map(r => r.source))].join('、')));
      } else if (!pointsPool) {
        for (const r of routes) {
          const flag = r.bit == null || this.habitats == null ? '' : this.habitats & (1 << r.bit) ? '已解锁 · ' : '待完成 · ';
          row.append(el('div', 'px-grow', flag + r.text));
        }
      }
      detail.append(row);
    }
    if (current.later.length) {
      detail.append(el('b', 'px-sec-t', '后续开放 · 不计入本转'));
      for (const turn of [...new Set(current.later.map(r => r.trans))].sort((a,b) => a-b)) {
        const pets = [...new Set(current.later.filter(r => r.trans === turn).map(r => r.pet))];
        const names = pets.filter(p => current !== t || !current.later.some(r => r.pet === p && r.trans < turn))
          .map(p => petLabel(p) + (this.isLit(p) ? '✓' : ''));
        if (names.length) detail.append(el('div', 'px-grow', (isFinite(turn) ? turn + '转' : '依出生村') + ' · ' + names.join('、')));
      }
    }
    detail.scrollTop = top;
  }

  private showRewards(open: boolean) {
    if (!open) this.box.classList.remove('progress-page');
    if (open) this.requestCollection();
    this.box.classList.toggle('reward-page', open);
    this.refreshRewards();
    this.rewardToggle.focus();
  }

  private claimedRewards(): string[] {
    let got: string[] = [];
    try { got = JSON.parse(localStorage.getItem(this.rewardKey) ?? '[]'); } catch { /* 无痕模式 */ }
    for (const r of confirmedAwards(this.circuit?.dexAwards)) if (!got.includes(r.name)) got.push(r.name);
    return got;
  }

  private received(name: string, got: string[]) {
    if (got.includes(name) || got.includes(oldReward.get(name) ?? name)) return true;
    const prior = replacement.get(name);
    return !!prior && got.includes(prior) && DEX_REWARDS.some(r => r.name === name && this.hasKey(name, r.gfx));
  }

  // 旧版已领过的档位仍计数，新宠的补领资格单独判断。
  private claimedTiers(got: string[]) {
    return DEX_REWARDS.filter(r => this.received(r.name, got) || got.includes(replacement.get(r.name) ?? r.name)).length;
  }

  private makeup(name: string, got: string[]) {
    const prior = replacement.get(name);
    return !!prior && got.includes(prior) && !this.received(name, got);
  }

  private verifiedCount() {
    const words = this.circuit?.dexSeen;
    if (!words) return 0;
    return POKEDEX_PETS.filter((_, i) => dexRecorded(words, i)).length;
  }

  // 旧浏览器的领取记录仅保留作展示。资格和防重都以当前角色的存档为准。
  private readyRewards() {
    const verified = this.verifiedCount();
    const confirmed = confirmedAwards(this.circuit?.dexAwards);
    return DEX_REWARDS.filter(r => !confirmed.includes(r) &&
      verified * 100 >= POKEDEX_PETS.length * r.percent && this.getTrans() >= r.trans);
  }

  private renderReward(lit: number) {
    this.rememberEarned(lit);
    const got = this.claimedRewards();
    const open = this.box.classList.contains('reward-page');
    const verified = this.verifiedCount();
    const confirmed = confirmedAwards(this.circuit?.dexAwards).map(r => r.name);
    const pending = DEX_REWARDS.filter(r => !confirmed.includes(r.name));
    const ready = this.readyRewards();
    this.onRewardReady(ready.length > 0);
    this.rewardToggle.replaceChildren(el('span', '', open ? '返回相簿' : '图鉴奖励' + (ready.length ? ` · ${ready.length} 可领` : '')));
    this.rewardToggle.classList.toggle('ready', !open && !!ready.length);
    this.rewardToggle.setAttribute('aria-expanded', String(open));
    if (!open) return;

    if (this.box.classList.contains('progress-page')) { this.refreshCollection(); return; }
    const next = pending.find(r => !ready.includes(r));
    const trans = this.getTrans();
    let hint = confirmed.length === DEX_REWARDS.length ? '全部奖励已领取' : '部分奖励缺少发放记录，暂待核实';
    if (ready.length) hint = `有 ${ready.length} 只可领，请留出宠物空位`;
    else if (next) {
      const left = Math.ceil(POKEDEX_PETS.length * next.percent / 100) - verified;
      const needs = [left > 0 ? `再核实 ${left} 种` : '', trans < next.trans ? `升至 ${next.trans} 转` : ''].filter(Boolean);
      hint = `下一档 · ${next.percent}%　${needs.join('，')}`;
    }
    this.rewardHint.textContent = this.claiming ? '正在确认宠物是否到账' :
      !this.circuit?.dexSeen ? '正在核对角色存档' : (lit > verified ? `存档确认 ${verified} 种 · ` : '') + hint;
    this.rewardTitle.textContent = `图鉴奖励 · ${confirmed.length}/${DEX_REWARDS.length} 已领`;
    this.releaseIcons(this.rewardEl);
    this.rewardEl.replaceChildren();
    for (const r of DEX_REWARDS) {
      const done = confirmed.includes(r.name), ok = ready.includes(r), makeup = this.makeup(r.name, got);
      const b = el('button', 'px-rw noskin' + (done ? ' done' : ok ? ' ok' : r === next ? ' next' : ''));
      b.type = 'button';
      if (done) {
        const actual = got.includes(r.name) ? r : POKEDEX_PETS.find(p => p.name === (oldReward.get(r.name) ?? replacement.get(r.name))) ?? r;
        const img = el('span', 'px-prize');
        this.observeIcon(img, actual.gfx);
        b.append(img, el('b', '', actual.name));
      } else {
        b.append(el('span', 'px-mystery', '？'), el('b', '', makeup ? r.name : '神秘宠物'));
      }
      const need = Math.ceil(POKEDEX_PETS.length * r.percent / 100);
      const state = done ? '已领 ✓' : ok ? (makeup ? '补领' : '领取') : verified < need ? `还差 ${need - verified} 种` : `需 ${r.trans} 转`;
      b.append(el('span', 'px-req', makeup ? replacement.get(r.name) + '已领' : `${r.percent}% · ${r.trans ? r.trans + '转' : '不限转'}`),
        el('span', 'px-state', state));
      b.title = done ? '已经领过了' : ok && makeup ? '保留原奖励，补领一次' + r.name : ok ? '领取神秘宠物' :
        `人物${r.trans}转，点亮 ${r.percent}%（${need} 种），还差 ${Math.max(0, need - verified)} 种`;
      b.disabled = !ok || !!this.claiming;
      b.onclick = () => {
        if (this.claiming || !this.onClaim(r.enemy)) return;
        const pendingClaim = this.claiming = { enemy: r.enemy };
        window.setTimeout(() => {
          if (this.claiming !== pendingClaim) return;
          this.claiming = undefined;
          this.refreshRewards();
          showBottomLine('未确认到账，请先核对宠物栏再重试');
        }, 10000);
        this.renderReward(lit);
      };
      this.rewardEl.append(b);
    }
  }

  private renderManors() {
    const { mask, level } = this.getManor();
    const got = (i: number) => !!(mask & (1 << i));
    const ready = (i: number) => !got(i) && level >= 80 && this.getTrans() >= manors[i].trans;
    const count = manors.filter((_, i) => got(i)).length;
    const ids = manors.map((_, i) => i).filter(i => (manors[i].name + manors[i].manor).includes(this.query));
    this.releaseIcons(this.detailEl);
    this.listEl.replaceChildren();
    if (!ids.length) {
      this.detailEl.replaceChildren(el('div', 'px-empty', '没有符合条件的庄园坐骑'));
      return;
    }
    const select = (i: number) => {
      this.selectedManor = i;
      const m = manors[i];
      Array.from(this.listEl.children).forEach((r, k) => r.classList.toggle('on', ids[k] === i));
      this.releaseIcons(this.detailEl);
      const head = el('div', 'px-dhead'), stage = el('div', 'px-stage'), info = el('div', 'px-info');
      const big = el('span', 'px-big' + (got(i) ? '' : ' silhouette'));
      this.observeIcon(big, m.gfx);
      stage.append(big);
      info.append(el('div', 'px-dname', m.name),
        el('div', got(i) || ready(i) ? 'px-tag diff-easy' : 'px-tag', got(i) ? '已习得' : ready(i) ? '可购证' : '未达购证条件'),
        el('div', 'px-grow', m.trans + '转 · 80级'),
        el('div', 'px-grow', m.price.toLocaleString() + ' 石币'));
      head.append(stage, info);
      const place = el('div', 'px-sec'), row = el('div', 'px-zrow');
      const go = el('button', 'px-go noskin', '带路');
      go.onclick = () => this.onManor(m);
      row.append(el('span', 'px-zlabel px-howtxt', m.manor + '（' + m.x + ', ' + m.y + '）'), go);
      place.append(el('div', 'px-sec-t', '骑乘认证官 · 地图 ' + m.floor), row,
        el('div', 'px-ridenote', '买到骑宠证后，在背包双击使用，全队永久习得。'));
      const progress = el('div', 'px-sec');
      progress.append(el('div', 'px-sec-t', '已习得 ' + count + '/' + manors.length + '　可购证 ' + availableCount),
        el('div', 'px-ridenote', (count === manors.length ? '已获得' : '集齐获得') + '「十大庄园骑乘大师」'));
      this.detailEl.replaceChildren(head, place, progress);
      this.detailEl.scrollTop = 0;
    };
    const availableCount = manors.filter((_, i) => ready(i)).length;
    for (const i of ids) {
      const row = el('div', 'px-item' + (got(i) ? ' got' : ''));
      const wrap = el('span', 'px-thumb-wrap'), img = el('span', 'px-thumb' + (got(i) ? '' : ' silhouette'));
      this.observeIcon(img, manors[i].gfx);
      wrap.append(img);
      row.append(wrap, el('span', 'px-nm', manors[i].name),
        el('span', got(i) || ready(i) ? 'px-gotmark' : 'px-no', got(i) ? '✓' : ready(i) ? '可购' : manors[i].trans + '转'));
      row.onclick = () => select(i);
      this.listEl.append(row);
    }
    select(ids.includes(this.selectedManor) ? this.selectedManor : ids.find(ready) ?? ids.find(got) ?? ids[0]);
    this.listEl.children[ids.indexOf(this.selectedManor)]?.scrollIntoView({ block: 'nearest' });
  }

  private renderList() {
    const manor = this.tab === 'manor';
    if (manor || this.box.classList.contains('manor-page')) this.releaseIcons(this.listEl);
    this.box.classList.toggle('manor-page', manor);
    this.searchInput.placeholder = manor ? '搜索坐骑或庄园' : '搜索宠物名或编号';
    if (manor) return this.renderManors();
    const list = this.filtered();

    if (!list.length) {
      this.releaseIcons(this.detailEl);
      const isFavEmpty = this.tab === 'fav' && !this.query;
      this.listEl.replaceChildren(el('div', 'px-empty', isFavEmpty ? '还没有收藏宠物' : '没有符合条件的宠物'));
      this.detailEl.replaceChildren(el('div', 'px-empty', isFavEmpty ? '点击宠物旁的 ☆ 即可加入收藏' : '请调整分类或搜索词'));
      return;
    }

    let selected = list.find((p) => targetKey(p.name, p.gfx) === this.selectedKey);
    if (!selected) {
      selected = list[0];
      this.selectedKey = targetKey(selected.name, selected.gfx);
    }

    // 图鉴条目固定。搜索或重新打开时复用行与已加载的缩略图，见过、获得与收藏分别判断。
    const rows = list.map(p => {
      const k = targetKey(p.name, p.gfx);
      const got = this.isLit(p), known = this.known(p), fav = this.isFavorite(p);
      const prior = this.rowByKey.get(k);
      if (prior && prior.got === got && prior.known === known && prior.fav === fav) {
        prior.row.classList.toggle('on', k === this.selectedKey);
        this.io?.observe(prior.img);
        return prior.row;
      }
      if (prior) this.releaseIcons(prior.row);
      const row = el('div', 'px-item' + (k === this.selectedKey ? ' on' : '') + (got ? ' got' : ''));
      const thumbWrap = el('span', 'px-thumb-wrap');
      const img = el('span', 'px-thumb' + (known ? '' : ' silhouette'));
      this.observeIcon(img, p.gfx);
      thumbWrap.appendChild(img);

      const nm = el('span', 'px-nm', petLabel(p));
      const badges = el('span', 'px-mini');
      const ai = mainAttrIndex(p.attr);
      if (p.ride) badges.appendChild(el('span', 'px-ride', '骑'));
      if (got) badges.appendChild(el('span', 'px-gotmark', '✓'));
      const dot = el('i', 'px-dot');
      dot.style.flexShrink = '0';
      if (known && ai >= 0) {
        dot.style.background = ATTR_COLORS[ai];
      } else {
        dot.style.visibility = 'hidden';
        dot.setAttribute('aria-hidden', 'true');
      }
      badges.appendChild(dot);
      const favBtn = el('button', 'px-fav-btn noskin' + (fav ? ' on' : ''), fav ? '★' : '☆');
      favBtn.type = 'button';
      favBtn.title = fav ? '取消收藏' : '收藏';
      favBtn.setAttribute('aria-pressed', String(fav));
      favBtn.setAttribute('aria-label', (fav ? '取消收藏 ' : '收藏 ') + petLabel(p));
      favBtn.onclick = (e) => {
        e.stopPropagation();
        this.toggleFavorite(p);
      };
      badges.appendChild(favBtn);

      row.append(thumbWrap, nm, badges);
      row.onclick = () => {
        if (this.selectedKey === k) return;
        this.rowByKey.get(this.selectedKey)?.row.classList.remove('on');
        this.selectedKey = k;
        row.classList.add('on');
        this.renderDetail(p);
        this.detailEl.scrollTop = 0;
      };
      this.rowByKey.set(k, { row, img, got, known, fav });
      return row;
    });
    const current = this.listEl.children;
    if (current.length !== rows.length || rows.some((row, i) => current[i] !== row)) {
      this.listEl.replaceChildren(...rows);
    }
    this.renderDetail(selected);
  }

  private observeIcon(slot: HTMLElement, gfx: number) {
    slot.dataset.preview = String(gfx);
    if (this.io) this.io.observe(slot);
    else this.staticIcon(slot, gfx);
  }

  private staticIcon(slot: HTMLElement, gfx: number) {
    void iconUrl(gfx).then(url => {
      if (!url) return;
      const img = new Image();
      img.alt = '';
      img.draggable = false;
      img.src = url;
      slot.replaceChildren(img);
    });
  }

  private async playIcon(slot: HTMLElement) {
    if (this.previews.has(slot) || slot.firstChild) return;
    const gfx = Number(slot.dataset.preview);
    const big = slot.classList.contains('px-big');
    const size = big ? 84 : 48;
    const view = new SpritePreview(size, size, 3);
    view.dir = PET_PREVIEW_DIR;
    view.fallbackDirs = PET_PREVIEW_DIRS;
    this.previews.set(slot, view);
    const spr = await loadSpr(gfx);
    if (this.previews.get(slot) !== view) return;
    const idle = pickPreviewSeq(spr, 3, view.dir, view.fallbackDirs)?.frames;
    view.action = idle?.some(f => f.bmp !== idle[0].bmp) ? 3 : 4;
    if (!pickPreviewSeq(spr, view.action, view.dir, view.fallbackDirs) && !pickPreviewSeq(spr, 3, view.dir, view.fallbackDirs)) {
      this.stopIcon(slot);
      this.staticIcon(slot, gfx);
      return;
    }
    if (big) bindPreviewTurn(view, spr);
    slot.append(view.canvas);
    void view.set(gfx);
  }

  private stopIcon(slot: HTMLElement) {
    const view = this.previews.get(slot);
    if (!view) return;
    view.stop();
    view.canvas.remove();
    this.previews.delete(slot);
  }

  private releaseIcons(parent: HTMLElement) {
    parent.querySelectorAll<HTMLElement>('[data-preview]').forEach(slot => {
      this.io?.unobserve(slot);
      this.stopIcon(slot);
    });
  }

  private catchTag(p: PokedexPet, known: boolean) {
    if (p.minTrans && this.getTrans() < p.minTrans)
      return el('span', 'px-tag catch-locked', `需${'零一二三四五六'[p.minTrans] ?? p.minTrans}转才能捕捉`);
    if (p.deployTrans && this.getTrans() < p.deployTrans)
      return el('span', 'px-tag catch-locked', p.deployTrans === 1 ? '新宠一转可出战' : `${'零一二三四五六'[p.deployTrans]}转可出战`);
    if (!known) return null;
    const diff = catchDifficulty(p.get);
    const dTag = el('span', 'px-tag diff-' + diff.cls, `捕捉${diff.label}`);
    dTag.title = diff.tip;
    dTag.onpointerenter = () => showBottomLine(diff.tip);
    dTag.onpointerleave = () => showBottomLine('');
    return dTag;
  }

  private renderDetail(p: PokedexPet) {
    const got = this.isLit(p), known = this.known(p);
    const catchTag = this.catchTag(p, known);

    // 头部：大图 + 基本信息
    const head = el('div', 'px-dhead');
    const stage = el('div', 'px-stage');
    this.releaseIcons(this.detailEl);
    const big = el('span', 'px-big' + (known ? '' : ' silhouette'));
    big.setAttribute('role', 'img');
    big.setAttribute('aria-label', petLabel(p));
    this.observeIcon(big, p.gfx);
    const i = POKEDEX_PETS.indexOf(p);
    const words = this.circuit?.dexSeen;
    const localOnly = got && words && !dexRecorded(words, i);
    const status = el('span', 'px-status ' + (got ? 'got' : 'miss'), localOnly ? '待核实' : got ? '已点亮' : known ? '见过未获得' : '没见过');
    if (localOnly) status.title = '本地图鉴已点亮，角色存档尚未确认。可重新获得后打开图鉴奖励核对。';
    stage.append(big, status);

    const info = el('div', 'px-info');
    const nameRow = el('div', 'px-dname');
    const fav = this.isFavorite(p);
    const favDetail = el('button', 'px-fav-btn px-fav-detail noskin' + (fav ? ' on' : ''), fav ? '★ 已收藏' : '☆ 收藏');
    favDetail.type = 'button';
    favDetail.setAttribute('aria-pressed', String(fav));
    favDetail.onclick = () => this.toggleFavorite(p);
    nameRow.append(el('b', '', petLabel(p)), el('span', 'px-no', `本服 #${p.no}`), favDetail);

    if (!known) {
      info.append(nameRow);
      if (catchTag) info.append(catchTag);
      info.append(el('div', 'px-muted', '战斗中见过就能查看资料。'),
        el('div', 'px-muted', '你或伙伴获得后点亮，放生也保留。'));
      head.append(stage, info);
      if (p.ride) {
        info.append(el('div', 'px-ridenote', `骑乘：${p.rideNote}`));
        this.detailEl.replaceChildren(head, this.locations(p));
      } else this.detailEl.replaceChildren(head);
      return;
    }

    const tags = el('div', 'px-tags');
    const rTag = el('span', 'px-tag ' + (p.ride ? 'ride-yes' : 'ride-no'), p.ride ? (p.rideNote?.startsWith('要先') ? '可骑乘（要学）' : '可骑乘') : '不可骑');
    if (p.rideNote) {
      rTag.title = p.rideNote;
      rTag.onpointerenter = () => showBottomLine(p.rideNote!);
      rTag.onpointerleave = () => showBottomLine('');
    }
    tags.append(rTag);
    const sk = specialKind(p);
    if (sk) tags.append(el('span', 'px-tag', SPECIAL_KIND_NAMES[sk]));
    if (catchTag) tags.append(catchTag);
    if (autoCatch.hasTarget(p.name, p.gfx)) {
      tags.append(el('span', 'px-tag target', '定向抓中'));
    }

    info.append(nameRow, tags);
    if (p.rideNote) info.append(el('div', 'px-ridenote', `骑乘：${p.rideNote}`));
    const bars = attrBars(p.attr);
    bars.querySelectorAll<HTMLElement>('.attrrow').forEach((row, i) => {
      const fill = row.querySelector('i');
      if (fill) fill.style.width = p.attr[i] + '%';
    });
    for (const row of bars.children) {
      const label = row.children[0] as HTMLElement | undefined;
      const val = row.children[2] as HTMLElement | undefined;
      if (label?.style) label.style.flexShrink = '0';
      if (val?.style) val.style.flexShrink = '0';
    }
    info.append(bars);
    head.append(stage, info);

    // 成长参考
    const grow = el('div', 'px-sec');
    const gs = growthSummary(p);
    if (gs) {
      const f = (n: number) => n.toFixed(2);
      growthScores ??= POKEDEX_PETS.flatMap(pet => growthSummary(pet)?.score ?? []);
      const gHead = el('div', 'px-sec-t', `成长参考（${growthTier(gs.score, growthScores)} 级 · 均评 ${f(gs.score)}）`);
      gHead.title = '原版为了平衡宠物，基础属性越高，升级时给予的成长系数越低。\n评级只比较固定模板宠的每级平均攻、防、敏成长之和，血量单列。';
      const gRow = el('div', 'px-grow', `每级均长：血 ${f(gs.avg[0])}　攻 ${f(gs.avg[1])}　防 ${f(gs.avg[2])}　敏 ${f(gs.avg[3])}`);
      grow.append(gHead, gRow);
    } else if (fusionOnly(p)) {
      grow.append(el('div', 'px-sec-t', '融合成长与技能'),
        el('div', 'px-muted', '成长受亲本、喂养和孵化时人物转数影响。技能从主宠和第一只副宠继承，部分技能不能继承。'));
    } else {
      grow.append(el('div', 'px-sec-t', '成长参考'), el('div', 'px-muted', '暂无模板成长数据'));
    }

    const zonesSec = this.locations(p);
    this.detailEl.replaceChildren(head, grow, zonesSec);
    const label = zonesSec.querySelector('.px-sec-t');
    if (label && this.detailEl.scrollHeight > this.detailEl.clientHeight) {
      label.append(el('span', 'px-scroll-hint', '向下滚动查看更多'));
    }
  }

  private locations(p: PokedexPet) {
    // 出现地区
    const zonesSec = el('div', 'px-sec px-zones-sec');
    // 未领取时，普通图鉴也不提前透露奖励档位。
    const how = p.reward && !replacement.has(p.name) && !this.claimedRewards().includes(p.name)
      ? (p.how ?? []).filter(h => !h.text.startsWith('图鉴奖励'))
      : p.how ?? [];
    if (p.zones.length || !how.length) zonesSec.append(el('div', 'px-sec-t', `出现地区${p.zones.length ? `（${p.zones.length} 处）` : ''}`));
    const zList = el('div', 'px-zlist');
    if (!p.zones.length && !how.length) {
      zList.append(el('div', 'px-muted', '暂无获取记录'));
    } else {
      for (const z of p.zones) {
        const target = resolveZoneTarget(z);
        const zRow = el('div', 'px-zrow');
        const label = target.fl === 31806 && target.lvMin === 1 ? `矿山6楼 · 1级出没（${target.x},${target.y}）` : target.label;
        const zPlace = el('span', 'px-zlabel', label);
        zPlace.title = `${target.label}（地图 ${target.fl}，中心 ${target.x},${target.y}）`;
        const lvTxt = target.lvMin === target.lvMax ? `Lv${target.lvMin}` : `Lv${target.lvMin}~${target.lvMax}`;
        const zMeta = el('span', 'px-zmeta', `${lvTxt} · ${target.prob}%`);
        const go = el('button', 'px-go noskin', '带路');
        go.type = 'button';
        go.onclick = () => {
          autoCatch.addTarget(p.name, p.gfx);
          autoCatch.set(true);
          this.close();
          this.onGoCatch(p, target, this.autoIdle);
          const tip = this.autoIdle
            ? `已把「${p.name}」加入定向抓，到了会自动开原地遇敌抓 ${p.name}`
            : `已把「${p.name}」加入定向抓。到了开原地遇敌（Shift+F）+ 自动战斗就会自动抓 ${p.name}`;
          showBottomLine(tip);
        };
        go.onpointerenter = () => showBottomLine(`自动走到 ${target.label} (${target.x},${target.y})，并把「${p.name}」加入定向抓名单。`);
        go.onpointerleave = () => showBottomLine('');
        zRow.append(zPlace, zMeta, go);
        zList.appendChild(zRow);
      }
    }
    if (p.zones.length || !how.length) zonesSec.append(zList);
    if (how.length) {
      zonesSec.append(el('div', 'px-sec-t', `${p.zones.length ? '其它获得方式' : '获得方式'}（${how.length}）`));
      const hList = el('div', 'px-zlist');
      for (const h of how) {
        const hRow = el('div', 'px-zrow');
        const txt = el('span', 'px-zlabel px-howtxt', h.text);
        if (h.fl == null) {
          hRow.append(txt);
          hList.append(hRow);
          continue;
        }
        const go = el('button', 'px-go noskin', '带路');
        go.type = 'button';
        go.onclick = () => {
          if (h.kind === 'item') { autoCatch.addTarget(p.name, p.gfx, h.fl); autoCatch.set(true); }
          this.close();
          this.onGoPlace(h);
        };
        go.onpointerenter = () => showBottomLine(`自动走到 (${h.x},${h.y})${h.kind === 'item' ? `，并把「${p.name}」加入定向抓名单` : ''}。`);
        go.onpointerleave = () => showBottomLine('');
        hRow.append(txt, go);
        hList.appendChild(hRow);
      }
      zonesSec.append(hList);
    }

    return zonesSec;
  }
}
