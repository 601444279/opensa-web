// 宠物图鉴石框窗（12-11 老板方案：底部「相簿」直接改成宠物图鉴）。
// 功能：
//   - 分类页签（全部 / 地水火风 / 可骑 / 野外可抓 / 特殊宠（老板个人设置，开关关着就没有）/ 已获取）+ 名字搜索；
//   - 没拿到过的宠物图显示黑色剪影（CSS filter: brightness(0)），名字照常显示方便搜索；
//   - 详情：站立大图、名字、地水火风属性条、可否骑乘和怎么骑（tools/encounter_table.mjs rideHow）、捕捉难度（enemybase E_T_GET / battle_event.c:3718）、
//     模板参考成长（复用 ui/petgrowth.ts refGrowth）、出现地区列表（区域名、等级、机率、「前往」钮）；
//   - 一键去抓：点「前往」用任务引导同套自动走路走到区域中心，同时自动把这只宠加进定向捉宠名单（ui/auto_catch.ts），
//     可选勾选「到了自动开原地遇敌」（默认关）。
//   - 已获取记录按账号存本机（store.ts skey）。
import { skey } from '../store.ts';
import type { Pet } from '../net/status.ts';
import { claimSlot, showBottomLine } from './skin.ts';
import { attrBars, ATTR_COLORS } from './bars.ts';
import { iconUrl } from './panels.ts';
import { refGrowth, type PetBase } from './petgrowth.ts';
import { autoCatch, targetKey, POKEDEX_PETS, specialKind, SPECIAL_KIND_NAMES, type PokedexPet, type PokedexZone, type PokedexHow } from './auto_catch.ts';

type TabKey = 'all' | 'earth' | 'water' | 'fire' | 'wind' | 'ride' | 'wild' | 'special' | 'caught';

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
];

const POKEDEX_KEYS = new Set(POKEDEX_PETS.map((p) => targetKey(p.name, p.gfx)));
const KEY_CAUGHT = 'sa.pokedexCaught';
/** 12-17 老板：战斗里遇见过就点亮，不用抓到。抓到的另记（自动捉宠「只捉图鉴没有的」还按抓到算） */
const KEY_SEEN = 'sa.pokedexSeen';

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

/** 每级平均成长和总评（复用 petgrowth.ts refGrowth 与总评公式 血×0.25 + 攻 + 防 + 敏） */
function growthSummary(p: PokedexPet): { avg: number[]; score: number } | null {
  if (!p.init || !p.base.some((x) => x > 0)) return null;
  const b: PetBase = { no: p.no, name: p.name, gfx: p.gfx, init: p.init, lvup: p.lvup, base: p.base, rank: p.rank };
  const ref = refGrowth(b, p.rank);
  const avg = ref.avg;
  const score = avg[0] * 0.25 + avg[1] + avg[2] + avg[3];
  return { avg, score };
}

// 门槛与图鉴说明由 tools/encounter_table.mjs 同步生成。
export const DEX_REWARDS = POKEDEX_PETS.flatMap(p => p.reward ? [{ name: p.name, gfx: p.gfx, ...p.reward }] : [])
  .sort((a, b) => a.percent - b.percent);
const KEY_REWARD = 'sa.dexReward';

export class PokedexWindow {
  readonly box: HTMLDivElement;
  private body: HTMLDivElement;
  private tabBar = el('div', 'px-tabs');
  private searchInput = document.createElement('input');
  private progressEl = el('span', 'px-prog');
  private rewardToggle = el('button', 'px-switch noskin');
  private rewardTitle = el('b', 'px-reward-title', '图鉴奖励');
  private rewardHint = el('span', 'px-hint');
  private rewardEl = el('div', 'px-reward');
  /** 领图鉴奖励：返回 false 表示没发出去（宠物栏满、不在线），原因自己提示 */
  onClaim: (enemy: number) => boolean = () => false;
  /** 现在几转 */
  getTrans: () => number = () => 0;
  private listEl = el('div', 'px-list');
  private detailEl = el('div', 'px-detail');
  private tab: TabKey = 'all';
  private query = '';
  private selectedKey = '';
  private autoIdle = false;
  private caught = new Set<string>();
  private seen = new Set<string>();
  private io: IntersectionObserver | null = null;
  private rowByKey = new Map<string, HTMLElement>();

  onOpenChange: (open: boolean) => void = () => {};
  /** 一键去抓回调：走到区域中心，autoIdle 为 true 时到了自动开原地遇敌 */
  onGoCatch: (pet: PokedexPet, zone: PokedexZone, autoIdle: boolean) => void = () => {};
  /** 「其它获得方式」的带路：只走过去，不开自动抓 */
  onGoPlace: (how: PokedexHow) => void = () => {};

  private rewardKey: string;
  private earned = new Set<string>();
  onRewardReady: (ready: boolean) => void = () => {};
  private lastTrans = -1;
  refreshRewards(transOnly = false) {
    if (transOnly && this.lastTrans === this.getTrans()) return;
    this.lastTrans = this.getTrans();
    this.renderReward(POKEDEX_PETS.filter(p => this.isLit(p)).length); }

  constructor(host: HTMLElement, character: string) {
    this.rewardKey = skey(KEY_REWARD + '.' + character);
    try {
      // 旧版没有按角色分开，首次进入时只迁给当前角色。
      const old = localStorage.getItem(skey(KEY_REWARD));
      if (old && !localStorage.getItem(this.rewardKey)) {
        localStorage.setItem(this.rewardKey, old);
        localStorage.removeItem(skey(KEY_REWARD));
      }
      this.earned = new Set(JSON.parse(localStorage.getItem(this.rewardKey + '.earned') ?? '[]'));
    } catch { /* 无痕模式 */ }
    this.loadCaught();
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

    this.body.append(top, main, this.rewardEl);
    this.box.append(title, this.body, foot);
    host.appendChild(this.box);

    // 懒加载左侧列表缩略图，避免一次 600 只全发请求
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver((entries) => {
        for (const ent of entries) {
          if (!ent.isIntersecting) continue;
          const img = ent.target as HTMLImageElement;
          this.io?.unobserve(img);
          const gfx = Number(img.dataset.gfx);
          if (gfx) iconUrl(gfx).then((u) => { if (u) img.src = u; });
        }
      }, { root: this.listEl, rootMargin: '80px' });
    }
  }

  private loadCaught() {
    try {
      const raw = localStorage.getItem(skey(KEY_CAUGHT));
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const k of arr) if (typeof k === 'string') this.caught.add(k);
        }
      }
      const rs = localStorage.getItem(skey(KEY_SEEN));
      const arr2 = rs ? JSON.parse(rs) : [];
      if (Array.isArray(arr2)) for (const k of arr2) if (typeof k === 'string') this.seen.add(k);
    } catch { /* 无痕模式或旧数据 */ }
  }

  private saveCaught() {
    try {
      localStorage.setItem(skey(KEY_CAUGHT), JSON.stringify([...this.caught]));
    } catch { /* 无痕模式 */ }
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
      if (this.seen.has(k) || !POKEDEX_KEYS.has(k)) continue;
      this.seen.add(k); changed = true;
    }
    if (!changed) return;
    try { localStorage.setItem(skey(KEY_SEEN), JSON.stringify([...this.seen])); } catch { /* 无痕模式 */ }
    if (this.isOpen) this.render(); else this.refreshRewards();
  }

  /** 点亮：战斗里见过或者抓到过 */
  isLit(p: PokedexPet): boolean { return this.isCaught(p) || this.seen.has(targetKey(p.name, p.gfx)); }

  /** 自动捉宠「只捉图鉴没有的」用：按名字+图号查 */
  hasKey(name: string, gfx: number): boolean { return this.caught.has(targetKey(name, gfx)); }

  isCaught(p: PokedexPet): boolean {
    return this.caught.has(targetKey(p.name, p.gfx)) || this.caught.has(`id:${p.no}`);
  }

  get isOpen() { return !this.box.hidden; }
  open() {
    claimSlot('left', this.box, () => this.close());
    this.box.classList.remove('reward-page');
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
    showBottomLine('');
    this.onOpenChange(false);
  }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  private filtered(): PokedexPet[] {
    const q = this.query;
    const out = POKEDEX_PETS.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !String(p.no).includes(q)) return false;
      switch (this.tab) {
        case 'earth': return matchesAttr(p.attr, 0);
        case 'water': return matchesAttr(p.attr, 1);
        case 'fire': return matchesAttr(p.attr, 2);
        case 'wind': return matchesAttr(p.attr, 3);
        case 'ride': return p.ride;
        case 'wild': return p.zones.length > 0;
        case 'special': return specialKind(p) > 0;
        case 'caught': return this.isLit(p);
        default: return true;
      }
    });
    const firstTrans = (p: PokedexPet) => Math.min(p.minTrans ?? 7, p.reward?.trans ?? 7, p.special && !p.minTrans && !p.reward ? 0 : 7);
    return this.tab === 'special' ? out.sort((a, b) => firstTrans(a) - firstTrans(b) || a.no - b.no) : out;
  }

  render() {
    // 1. 分类页签
    this.tabBar.replaceChildren(...TABS.map((t) => {
      const b = el('button', 'px-tab noskin' + (this.tab === t.key ? ' on' : ''), t.label);
      b.type = 'button';
      b.onclick = () => {
        if (this.tab === t.key) return;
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
    this.progressEl.textContent = `点亮 ${caughtCount} / ${POKEDEX_PETS.length}　${Math.floor(percent)}%`;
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
      try { localStorage.setItem(this.rewardKey + '.earned', JSON.stringify([...this.earned])); } catch { /* 无痕模式 */ }
    }
  }

  private showRewards(open: boolean) {
    this.box.classList.toggle('reward-page', open);
    this.refreshRewards();
    this.rewardToggle.focus();
  }

  private claimedRewards(): string[] {
    try { return JSON.parse(localStorage.getItem(this.rewardKey) ?? '[]'); } catch { return []; }
  }

  private renderReward(lit: number) {
    this.rememberEarned(lit);
    const got = this.claimedRewards();
    const open = this.box.classList.contains('reward-page');
    const pending = DEX_REWARDS.filter(r => !got.includes(r.name));
    const ready = pending.filter(r => this.earned.has(r.name));
    this.onRewardReady(ready.length > 0);
    this.rewardToggle.replaceChildren(el('span', '', open ? '返回相簿' : '图鉴奖励' + (ready.length ? ` · ${ready.length} 可领` : '')));
    this.rewardToggle.classList.toggle('ready', !open && !!ready.length);
    this.rewardToggle.setAttribute('aria-expanded', String(open));
    if (!open) return;

    const next = pending.find(r => !this.earned.has(r.name));
    const trans = this.getTrans();
    let hint = '全部奖励已领取';
    if (ready.length) hint = `有 ${ready.length} 只可领，请留出宠物空位`;
    else if (next) {
      const left = Math.ceil(POKEDEX_PETS.length * next.percent / 100) - lit;
      const needs = [left > 0 ? `再点亮 ${left} 种` : '', trans < next.trans ? `升至 ${next.trans} 转` : ''].filter(Boolean);
      hint = `下一档 · ${next.percent}%　${needs.join('，')}`;
    }
    this.rewardHint.textContent = hint;
    this.rewardTitle.textContent = `图鉴奖励 · ${DEX_REWARDS.length - pending.length}/${DEX_REWARDS.length} 已领`;
    this.rewardEl.replaceChildren();
    for (const r of DEX_REWARDS) {
      const done = got.includes(r.name), ok = !done && this.earned.has(r.name);
      const b = el('button', 'px-rw noskin' + (done ? ' done' : ok ? ' ok' : r === next ? ' next' : ''));
      b.type = 'button';
      if (done) {
        const img = document.createElement('img');
        img.alt = '';
        img.draggable = false;
        iconUrl(r.gfx).then(u => { if (u) img.src = u; });
        b.append(img, el('b', '', r.name));
      } else {
        b.append(el('span', 'px-mystery', '？'), el('b', '', '神秘宠物'));
      }
      const need = Math.ceil(POKEDEX_PETS.length * r.percent / 100);
      const state = done ? '已领 ✓' : ok ? '领取' : lit < need ? `还差 ${need - lit} 种` : `需 ${r.trans} 转`;
      b.append(el('span', 'px-req', `${r.percent}% · ${r.trans ? r.trans + '转' : '不限转'}`),
        el('span', 'px-state', state));
      b.title = done ? '已经领过了' : ok ? '领取神秘宠物' :
        `人物${r.trans}转，点亮 ${r.percent}%（${need} 条），还差 ${Math.max(0, need - lit)} 条`;
      b.disabled = !ok;
      b.onclick = () => {
        if (!this.onClaim(r.enemy)) return;
        got.push(r.name);
        try { localStorage.setItem(this.rewardKey, JSON.stringify(got)); } catch { /* 无痕模式 */ }
        this.renderReward(lit);
      };
      this.rewardEl.append(b);
    }
  }

  private renderList() {
    const list = this.filtered();
    this.io?.disconnect();
    this.rowByKey.clear();

    if (!list.length) {
      this.listEl.replaceChildren(el('div', 'px-empty', '没有符合条件的宠物'));
      this.detailEl.replaceChildren(el('div', 'px-empty', '请调整分类或搜索词'));
      return;
    }

    let selected = list.find((p) => targetKey(p.name, p.gfx) === this.selectedKey);
    if (!selected) {
      selected = list[0];
      this.selectedKey = targetKey(selected.name, selected.gfx);
    }

    const frag = document.createDocumentFragment();
    for (const p of list) {
      const k = targetKey(p.name, p.gfx);
      const got = this.isLit(p);
      const row = el('div', 'px-item' + (k === this.selectedKey ? ' on' : '') + (got ? ' got' : ''));
      const thumbWrap = el('span', 'px-thumb-wrap');
      const img = document.createElement('img');
      img.className = 'px-thumb' + (got ? '' : ' silhouette');
      img.alt = '';
      img.draggable = false;
      img.dataset.gfx = String(p.gfx);
      if (this.io) this.io.observe(img);
      else iconUrl(p.gfx).then((u) => { if (u) img.src = u; });
      thumbWrap.appendChild(img);

      const nm = el('span', 'px-nm', p.name);
      const badges = el('span', 'px-mini');
      const ai = mainAttrIndex(p.attr);
      if (ai >= 0) {
        const dot = el('i', 'px-dot');
        dot.style.background = ATTR_COLORS[ai][0];
        badges.appendChild(dot);
      }
      if (p.ride) badges.appendChild(el('span', 'px-ride', '骑'));
      if (this.isCaught(p)) badges.appendChild(el('span', 'px-gotmark', '✓'));

      row.append(thumbWrap, nm, badges);
      row.onclick = () => {
        if (this.selectedKey === k) return;
        this.rowByKey.get(this.selectedKey)?.classList.remove('on');
        this.selectedKey = k;
        row.classList.add('on');
        this.renderDetail(p);
        this.detailEl.scrollTop = 0;
      };
      this.rowByKey.set(k, row);
      frag.appendChild(row);
    }
    this.listEl.replaceChildren(frag);
    this.renderDetail(selected);
  }

  private renderDetail(p: PokedexPet) {
    const got = this.isLit(p);
    const owned = this.isCaught(p);
    const diff = catchDifficulty(p.get);

    // 头部：大图 + 基本信息
    const head = el('div', 'px-dhead');
    const stage = el('div', 'px-stage');
    const big = document.createElement('img');
    big.className = 'px-big' + (got ? '' : ' silhouette');
    big.alt = p.name;
    big.draggable = false;
    iconUrl(p.gfx).then((u) => { if (u) big.src = u; });
    stage.append(big, el('span', 'px-status ' + (owned || got ? 'got' : 'miss'), owned ? '已获取' : got ? '见过' : '没见过'));

    const info = el('div', 'px-info');
    const nameRow = el('div', 'px-dname');
    nameRow.append(el('b', '', p.name), el('span', 'px-no', `#${p.no}`));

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
    const dTag = el('span', 'px-tag diff-' + diff.cls, `捕捉${diff.label}`);
    dTag.title = diff.tip;
    dTag.onpointerenter = () => showBottomLine(diff.tip);
    dTag.onpointerleave = () => showBottomLine('');
    tags.append(dTag);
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
    info.append(bars);
    head.append(stage, info);

    // 成长参考
    const grow = el('div', 'px-sec');
    const gs = growthSummary(p);
    if (gs) {
      const f = (n: number) => n.toFixed(2);
      const gHead = el('div', 'px-sec-t', `成长参考（${p.rank} 档 · 均评 ${f(gs.score)}）`);
      gHead.title = '按服务端 enemybase 模板与 petgrowth.ts 公式估算每升一级平均成长（血×0.25 + 攻 + 防 + 敏）';
      const gRow = el('div', 'px-grow', `每级均长：血 ${f(gs.avg[0])}　攻 ${f(gs.avg[1])}　防 ${f(gs.avg[2])}　敏 ${f(gs.avg[3])}`);
      grow.append(gHead, gRow);
    } else {
      grow.append(el('div', 'px-sec-t', '成长参考'), el('div', 'px-muted', '暂无模板成长数据'));
    }

    // 出现地区
    const zonesSec = el('div', 'px-sec px-zones-sec');
    // 未领取时，普通图鉴也不提前透露奖励档位。
    const how = p.reward && !this.claimedRewards().includes(p.name)
      ? (p.how ?? []).filter(h => !h.text.startsWith('图鉴奖励'))
      : p.how ?? [];
    if (p.zones.length || !how.length) zonesSec.append(el('div', 'px-sec-t', `出现地区${p.zones.length ? `（${p.zones.length} 处）` : ''}`));
    const zList = el('div', 'px-zlist');
    if (!p.zones.length && !how.length) {
      zList.append(el('div', 'px-muted', '暂无获取记录'));
    } else {
      for (const z of p.zones) {
        const zRow = el('div', 'px-zrow');
        const zPlace = el('span', 'px-zlabel', z.label);
        zPlace.title = `${z.label}（地图 ${z.fl}，中心 ${z.x},${z.y}）`;
        const lvTxt = z.lvMin === z.lvMax ? `Lv${z.lvMin}` : `Lv${z.lvMin}~${z.lvMax}`;
        const zMeta = el('span', 'px-zmeta', `${lvTxt} · ${z.prob}%`);
        const go = el('button', 'px-go noskin', '带路');
        go.type = 'button';
        go.onclick = () => {
          autoCatch.addTarget(p.name, p.gfx);
          autoCatch.set(true);
          this.close();
          this.onGoCatch(p, z, this.autoIdle);
          const tip = this.autoIdle
            ? `已把「${p.name}」加入定向抓，到了会自动开原地遇敌抓 ${p.name}`
            : `已把「${p.name}」加入定向抓。到了开原地遇敌（G）+ 自动战斗就会自动抓 ${p.name}`;
          showBottomLine(tip);
        };
        go.onpointerenter = () => showBottomLine(`自动走到 ${z.label} (${z.x},${z.y})，并把「${p.name}」加入定向抓名单。`);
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
          if (h.kind === 'item') { autoCatch.addTarget(p.name, p.gfx); autoCatch.set(true); }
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

    this.detailEl.replaceChildren(head, grow, zonesSec);
    const label = zonesSec.querySelector('.px-sec-t');
    if (label && this.detailEl.scrollHeight > this.detailEl.clientHeight) {
      label.append(el('span', 'px-scroll-hint', '向下滚动查看更多'));
    }
  }
}
