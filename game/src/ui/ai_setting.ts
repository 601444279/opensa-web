// “自动战斗设定”窗（原版 system/ai_setting.cpp AI_SettingProc，8.0 打开了 _ATTACK_AI、_AI_OTHER）。
// 从「通用设置 → 原版战斗细项」打开，画在画面正中：底图 35225（413×302），五行三列
//   补血：精灵（或使用道具）/ 先补谁 / 低于百分之几      补气：使用道具或嗜血成性 / 自己 / 低于百分之几
//   首次：第一回合放的精灵 / 给谁                      复活：精灵（或使用道具）/ 复活谁
//   攻击：普通攻击 / 敌人（原版还能挑职业技能，这边没有职业）
// 每格右边一对上下箭头（26064 上、26066 下）换选项，“确定”(26262) 存、“取消”(26264) 不存；右边“其它功能”小窗只有“自动丢肉”。
// 设定按账号存在本机（原版存 data\AISetting.dat，按账号一条）。
import { hasMedicineWater, medicineMeat, trialMeat } from './meat_keep.ts';
import type { Magic } from '../net/status.ts';
import { skey } from '../store.ts';
import { imgButton, showBottomLine } from './skin.ts';
import { aiDefault, has, MAX_MAGIC, MT, T, type AiSetting } from './battle_ai.ts';

const key = () => { let u = ''; try { u = localStorage.getItem(skey('sa.lastUser')) ?? ''; } catch { /* 无痕 */ } return skey(`sa.aiSetting.${u}`); };

let cur: AiSetting = aiDefault();
let loadedFor = '';

/** 现在的设定（换了账号就重读） */
export function aiSetting(): AiSetting {
  const k = key();
  if (k !== loadedFor) {
    loadedFor = k;
    cur = aiDefault();
    try {
      const j = JSON.parse(localStorage.getItem(k) ?? 'null') as Partial<AiSetting> | null;
      if (j && Array.isArray(j.method) && Array.isArray(j.target) && Array.isArray(j.limit)) {
        // 原版 AI_Init：读到存档就 AI_CheckSetting（精灵那几项要等精灵栏到了、开窗时再查，这里只改不合法的复活对象）
        cur = { ...cur, ...j } as AiSetting;
        const t = cur.target[3];
        if (t !== T.MYSIDE && t !== T.MYPET && (t < T.P1 || t > T.P5)) cur.target[3] = T.MYPET;
        // 宠物自动以前是战斗画面上的勾，存在 sa.petAuto；挪进这里后第一次读档时接过来
        if (cur.petAuto === undefined) cur.petAuto = localStorage.getItem(skey('sa.petAuto')) === '1';
      } else save(cur);   // 原版 AI_Load 读不到就把默认写进档，这一次不查（所以新账号第一次登录不会自动复活宠物）
    } catch { /* 坏档就用默认 */ }
  }
  return cur;
}
function save(s: AiSetting) {
  cur = s;
  try { localStorage.setItem(key(), JSON.stringify(s)); } catch { /* 无痕 */ }
}

const useful = (m: Magic | null | undefined): m is Magic => !!m;
const isCure = (m: Magic | null | undefined) => useful(m) && has(m.memo, '耐久力', '回复');
const isRevive = (m: Magic | null | undefined) => useful(m) && has(m.memo, '气绝状态', '回复');

/** 原版 AI_SetMethod：换了精灵，对象跟着精灵定 */
function targetFor(mt: number): number | null {
  switch (mt) {
    case MT.MYSELF: return T.MYSELF;
    case MT.ALLMYSIDE: case MT.WHOLEOTHERSIDE: return T.MYSIDE;
    case MT.OTHER: return T.MYSELF;
    case MT.ALLOTHERSIDE: case MT.ALL_ROWS: return T.OTHERSIDE;
    case MT.ALL: return T.ALL;
    case MT.SINGLE: return T.OTHERONE;
    case MT.ONE_ROW: return T.ONE_ROW;
  }
  return null;
}

/** 原版 AI_CheckSetting：精灵换了、没了，设定跟着改对（打开窗口时做一次） */
export function checkSetting(s: AiSetting, magics: (Magic | null)[]): AiSetting {
  const n = structuredClone(s);
  for (let i = 0; i < 5; i++) if (!(n.limit[i] >= 0 && n.limit[i] <= 100) || n.limit[i] % 5) n.limit[i] = 30;
  const mg = (i: number) => (i >= 0 && i < MAX_MAGIC ? magics[i] : null);
  // 补血
  const m0 = mg(n.method[0]);
  if (n.method[0] >= 0 && n.method[0] < MAX_MAGIC) {
    if (isCure(m0)) {
      if (m0!.target === MT.MYSELF) n.target[0] = T.MYSELF;
      else if (m0!.target === MT.ALLMYSIDE || m0!.target === MT.WHOLEOTHERSIDE) n.target[0] = T.MYSIDE;
      else if (m0!.target !== MT.OTHER) { n.method[0] = MAX_MAGIC; n.target[0] = T.MYSELF; }
    } else { n.method[0] = MAX_MAGIC; n.target[0] = T.MYSELF; }
  } else {
    n.method[0] = MAX_MAGIC;
    if (n.target[0] !== T.MYSELF && n.target[0] !== T.MYPET && (n.target[0] < T.P1 || n.target[0] > T.P5)) n.target[0] = T.MYSELF;
  }
  // 补气：没有“嗜血成性”就只能用道具
  n.method[1] = -1; n.target[1] = T.MYSELF;
  // 首次：精灵的对象和设定的对象要对得上
  const m2 = mg(n.method[2]);
  if (!useful(m2)) n.method[2] = -1;
  else {
    const t = n.target[2];
    const ok = (() => {
      switch (m2.target) {
        case MT.MYSELF: return t === T.MYSELF;
        case MT.ALLMYSIDE: return t === T.MYSIDE;
        case MT.WHOLEOTHERSIDE: return t === T.MYSIDE || t === T.OTHERSIDE;
        case MT.OTHER: return t === T.MYSELF || t === T.MYPET || t === T.OTHERONE || (t >= T.P1 && t <= T.P5);
        case MT.ALLOTHERSIDE: case MT.ALL_ROWS: return t === T.OTHERSIDE;
        case MT.ALL: return t === T.ALL;
        case MT.SINGLE: return t === T.OTHERONE;
        case MT.ONE_ROW: return t === T.ONE_ROW;
      }
      return false;
    })();
    if (!ok) n.method[2] = -1;
  }
  // 复活
  if (!(n.method[3] >= 0 && n.method[3] < MAX_MAGIC && isRevive(mg(n.method[3])))) n.method[3] = MAX_MAGIC;
  if (n.target[3] !== T.MYSIDE && n.target[3] !== T.MYPET && (n.target[3] < T.P1 || n.target[3] > T.P5)) n.target[3] = T.MYPET;
  // 攻击：没有职业技能，就是普通攻击
  n.method[4] = MAX_MAGIC; n.target[4] = T.OTHERONE;
  return n;
}

// ---------- 原版的上下箭头规则 ----------
/** 补血精灵（AI_SetUp/DownCureMethod）：在“回复耐久力”的精灵里往后/往前找，找不到就是“使用道具” */
function stepCure(s: AiSetting, magics: (Magic | null)[], up: boolean) {
  const from = up ? (s.method[0] + 1 > MAX_MAGIC ? 0 : s.method[0] + 1) : (s.method[0] < 0 ? MAX_MAGIC : s.method[0]);
  s.method[0] = MAX_MAGIC; s.target[0] = T.MYSELF;
  for (let i = up ? from : from - 1; up ? i < MAX_MAGIC : i >= 0; i += up ? 1 : -1) {
    if (isCure(magics[i])) { s.method[0] = i; const t = targetFor(magics[i]!.target); if (t != null) s.target[0] = t; break; }
  }
}
/** 首次精灵（AI_SetUp/DownFirstMethod，没有职业时）：任何精灵都行，到头就是“不能使用” */
function stepFirst(s: AiSetting, magics: (Magic | null)[], up: boolean) {
  const from = up ? (s.method[2] + 1 > MAX_MAGIC ? 0 : s.method[2] + 1) : (s.method[2] < 0 ? MAX_MAGIC : s.method[2]);
  s.method[2] = -1;
  for (let i = up ? from : from - 1; up ? i < MAX_MAGIC : i >= 0; i += up ? 1 : -1) {
    if (useful(magics[i])) { s.method[2] = i; const t = targetFor(magics[i]!.target); if (t != null) s.target[2] = t; break; }
  }
}
/** 复活精灵（AI_SetUp/DownResurrectMethod）：在“回复气绝状态”的精灵里找，找不到就是“使用道具”；对象回到宠物 */
function stepRevive(s: AiSetting, magics: (Magic | null)[], up: boolean) {
  const from = up ? (s.method[3] + 1 > MAX_MAGIC ? 0 : s.method[3] + 1) : (s.method[3] < 0 ? MAX_MAGIC : s.method[3]);
  s.method[3] = MAX_MAGIC; s.target[3] = T.MYPET;
  for (let i = up ? from : from - 1; up ? i < MAX_MAGIC : i >= 0; i += up ? 1 : -1) {
    if (isRevive(magics[i])) { s.method[3] = i; break; }
  }
}
/** 对象（AI_SetUp/DownTarget，which 0 补血、2 首次） */
function stepTarget(s: AiSetting, magics: (Magic | null)[], which: number, up: boolean) {
  const m = s.method[which], t = s.target[which];
  const P = (x: number) => x >= T.P1 && x <= T.P5;
  if (m >= MAX_MAGIC) {
    // 用道具：自己 → 玩家一~五 → 宠物 → 自己（上箭头倒过来）
    if (up) s.target[which] = P(t) ? (t - 1 < T.P1 ? T.MYSELF : t - 1) : t === T.MYPET ? T.P5 : T.MYPET;
    else s.target[which] = P(t) ? (t + 1 > T.P5 ? T.MYPET : t + 1) : t === T.MYPET ? T.MYSELF : T.P1;
    return;
  }
  if (m < 0) return;
  const mg = magics[m];
  if (!mg) return;
  switch (mg.target) {
    case MT.MYSELF: s.target[which] = T.MYSELF; break;
    case MT.ALLMYSIDE: s.target[which] = T.MYSIDE; break;
    case MT.WHOLEOTHERSIDE: if (which !== 0) s.target[which] = t === T.MYSIDE ? T.OTHERSIDE : T.MYSIDE; break;
    case MT.OTHER:
      if (up) {
        if (P(t)) s.target[which] = t - 1 < T.P1 ? T.MYSELF : t - 1;
        else if (t === T.MYPET) s.target[which] = which !== 0 ? T.OTHERONE : T.MYSIDE;
        else if (t === T.MYSIDE) s.target[which] = which !== 0 ? T.OTHERONE : T.P5;
        else if (t === T.OTHERONE) s.target[which] = T.P5;
        else s.target[which] = T.MYPET;
      } else {
        if (P(t)) s.target[which] = t + 1 > T.P5 ? (which !== 0 ? T.OTHERONE : T.MYPET) : t + 1;
        else if (t === T.OTHERONE) s.target[which] = T.MYPET;
        else if (t === T.MYPET) s.target[which] = T.MYSELF;
        else if (t === T.MYSELF) s.target[which] = T.MYSIDE;
        else s.target[which] = T.P1;
      }
      break;
    case MT.ALLOTHERSIDE: case MT.ALL_ROWS: s.target[which] = T.OTHERSIDE; break;
    case MT.ALL: s.target[which] = T.ALL; break;
    case MT.SINGLE: s.target[which] = T.OTHERONE; break;
    case MT.ONE_ROW: s.target[which] = T.ONE_ROW; break;
  }
}
/** 复活对象（按钮 16、17 自己的一套）：玩家一~五、宠物、我方全体 */
function stepReviveTarget(s: AiSetting, up: boolean) {
  const t = s.target[3], P = t >= T.P1 && t <= T.P5;
  if (up) s.target[3] = P ? (t - 1 < T.P1 ? T.MYSIDE : t - 1) : t === T.MYPET ? T.P5 : T.MYPET;
  else s.target[3] = P ? (t + 1 > T.P5 ? T.MYPET : t + 1) : t === T.MYPET ? T.MYSIDE : T.P1;
}
const stepLimit = (s: AiSetting, i: number, up: boolean) => { s.limit[i] = Math.max(0, Math.min(100, s.limit[i] + (up ? 5 : -5))); };

const TARGET_NAME: Record<number, string> = { 1: '自己', 2: '宠物', 3: '我方全体', 4: '敌人', 5: '敌人全体', 6: '全体', 7: '玩家一', 8: '玩家二', 9: '玩家三', 10: '玩家四', 11: '玩家五', 12: '敌一排' };

/** 原版每个按钮的说明（Notice[]，鼠标指着时底部写） */
const NOTICE = ['储存设定', '取消设定', '选择回复精灵', '选择回复精灵', '选择优先顺序', '选择优先顺序', '增加耐久力忍受度', '减少耐久力忍受度',
  '建议设定高于使用精灵所需MP', '建议设定高于使用精灵所需MP', '选择首次精灵', '选择首次精灵', '选择使用目标', '选择使用目标',
  '选择气绝回复方式', '选择气绝回复方式', '选择使用目标', '选择使用目标', '选择攻击方式', '选择攻击方式', '选择使用目标', '选择使用目标', '选择回复方式', '选择回复方式'];

export interface AiSettingHost {
  magics: () => (Magic | null)[];
  /** 放原版音效（217 选好、203 取消） */
  se: (no: number) => void;
}

/** 设定窗。原版窗口左上角 = ((640-413)/2, (480-302)/2)，这边画面 720 宽，按正中摆 */
export class AiSettingWindow {
  private box: HTMLDivElement;
  private other: HTMLDivElement;
  private work: AiSetting = aiDefault();
  private host: AiSettingHost;
  constructor(parent: HTMLElement, host: AiSettingHost) {
    this.host = host;
    this.box = document.createElement('div');
    this.box.id = 'aiSetting'; this.box.hidden = true;
    this.other = document.createElement('div');
    this.other.id = 'aiOther'; this.other.hidden = true;
    parent.append(this.box, this.other);
    // 原版 ESC：关窗不存（大窗、小窗一起关）——由 ui/esc.ts 统一调 close()
  }
  get isOpen() { return !this.box.hidden; }
  openDetails() {
    const layer = document.createElement('dialog');
    layer.id = 'aiDetails';
    layer.dataset.popup = '';
    layer.addEventListener('dismiss', () => this.close());
    layer.oncancel = e => { e.preventDefault(); this.close(); };
    layer.append(this.box, this.other);
    document.body.append(layer);
    layer.showModal();
    this.work = checkSetting(aiSetting(), this.host.magics());
    save(this.work);   // 原版 AI_CheckSetting 最后也 AI_Save
    this.work = structuredClone(this.work);
    this.box.hidden = false;
    this.render();
  }
  close() {
    this.box.hidden = true; this.other.hidden = true; showBottomLine('');
    const layer = this.box.closest('dialog');
    if (layer) {
      layer.close();
      document.body.append(this.box, this.other);
      layer.remove();
    }
  }

  private render() {
    const s = this.work, mg = this.host.magics(), box = this.box;
    box.replaceChildren();
    const txt = (t: string, x: number, y: number) => {
      const e = document.createElement('span'); e.className = 'ai-t'; e.textContent = t;
      e.style.left = `calc(var(--u) * ${x})`; e.style.top = `calc(var(--u) * ${y})`;
      box.append(e);
    };
    // 按钮：(ax, ay) 是原版 StockDispBuffer 的锚点（相对窗口左上角），图自己带偏移
    const btn = (id: number, up: number, down: number, ax: number, ay: number, fn: () => void, se = 217) => {
      const b = imgButton(up, down, ax, ay, 'abs', NOTICE[id], NOTICE[id], () => { this.host.se(se); fn(); });
      box.append(b);
    };
    const step = (fn: () => void) => () => { fn(); this.render(); };
    btn(0, 26262, 26263, 207, 152, () => { save(structuredClone(this.work)); this.close(); });
    btn(1, 26264, 26265, 207, 152, () => this.close(), 203);
    const U = [116, 203, 286], D = [97, 184, 267];
    const pair = (id: number, col: number, row: number, f: (up: boolean) => void) => {
      btn(id, 26064, 26065, U[col], 92 + 105 + row * 36, step(() => f(true)));
      btn(id + 1, 26066, 26067, D[col], 107 + 106 + row * 36, step(() => f(false)));
    };
    pair(2, 0, 0, (u) => stepCure(s, mg, u));
    pair(4, 1, 0, (u) => stepTarget(s, mg, 0, u));
    pair(6, 2, 0, (u) => stepLimit(s, 0, u));
    pair(22, 0, 1, () => { s.bloodMp = s.bloodMp === false; });
    pair(8, 2, 1, (u) => stepLimit(s, 1, u));
    pair(10, 0, 2, (u) => stepFirst(s, mg, u));
    pair(12, 1, 2, (u) => stepTarget(s, mg, 2, u));
    pair(14, 0, 3, (u) => stepRevive(s, mg, u));
    pair(16, 1, 3, (u) => stepReviveTarget(s, u));
    pair(18, 0, 4, () => {});   // 攻击方式：原版能挑职业技能，这边没有职业，只有普通攻击
    pair(20, 1, 4, () => {});
    // 五行字（黄字）：用什么 (85)、给谁 (236)、百分之几 (336，只有补血补气)
    for (let i = 0, dy = 102; i < 5; i++, dy += 36) {
      let str: string | null = null;
      if (i === 4) str = '普通攻击';
      else if (i === 1) str = s.bloodMp === false ? '使用道具' : '嗜血优先';
      else if (s.method[i] >= 0 && s.method[i] < MAX_MAGIC) str = mg[s.method[i]]?.name ?? null;
      else if (s.method[i] === MAX_MAGIC) str = '使用道具';
      txt(str ?? '不能使用', 85, dy);
      // 原版“不能使用”时第二列照样写这三个字，第三列空着
      txt(str != null ? TARGET_NAME[s.target[i]] ?? '错误请重设' : '不能使用', 236, dy);
      if (str != null && i < 2) txt(`${s.limit[i]}％`, 336, dy);
    }
    // 其它功能（原版白字，点了开右下小窗）
    const o = document.createElement('button'); o.type = 'button'; o.className = 'ai-o'; o.textContent = '其它功能';
    o.onclick = () => { this.other.hidden = false; this.renderOther(); };   // 原版点了只是打开（AI_Other_State = 1），再点不会关
    box.append(o);
    this.renderOther();
  }

  /** 其它功能小窗（原版 AI_OtherProc：MakeWindowDisp(413, 画面高/2+150, 3×2 格)）：自动丢肉 ＹＥＳ/Ｎ Ｏ，下面“关闭”钮。
   *  多一行我们加的“宠物自动”（12-11 从战斗画面上的勾挪进来）：窗口大小位置不变，两行和关闭钮排紧一点 */
  private renderOther() {
    const w = this.other;
    w.replaceChildren();
    if (w.hidden) return;
    const name = document.createElement('span'); name.className = 'ai-t white'; name.textContent = '自动丢肉';
    name.style.left = 'calc(var(--u) * 25)'; name.style.top = 'calc(var(--u) * 12)';
    const sw = document.createElement('button'); sw.type = 'button'; sw.className = 'ai-o'; sw.textContent = this.work.dropMeat ? ' ＹＥＳ ' : ' Ｎ  Ｏ ';
    sw.setAttribute('aria-pressed', String(this.work.dropMeat));
    sw.style.left = 'calc(var(--u) * 100)'; sw.style.top = 'calc(var(--u) * 12)';
    sw.onclick = () => { this.work.dropMeat = !this.work.dropMeat; this.renderOther(); };
    const name2 = document.createElement('span'); name2.className = 'ai-t white'; name2.textContent = '宠物自动';
    name2.style.left = 'calc(var(--u) * 25)'; name2.style.top = 'calc(var(--u) * 34)';
    const sw2 = document.createElement('button'); sw2.type = 'button'; sw2.className = 'ai-o'; sw2.textContent = this.work.petAuto ? ' ＹＥＳ ' : ' Ｎ  Ｏ ';
    sw2.setAttribute('aria-pressed', String(this.work.petAuto));
    sw2.style.left = 'calc(var(--u) * 100)'; sw2.style.top = 'calc(var(--u) * 34)';
    sw2.onpointerenter = () => showBottomLine('宠物自动（我们加的）：手动打的时候，宠物的回合自动用第一个技能打第一个敌人。');
    sw2.onpointerleave = () => showBottomLine('');
    sw2.onclick = () => { this.work.petAuto = !this.work.petAuto; this.renderOther(); };
    const close = imgButton(26042, null, 100, 64, 'abs', '关闭', '', () => {
      // 原版关小窗时就存（AI_Save），连同大窗里还没按确定的改动
      save(structuredClone(this.work)); w.hidden = true;
    });
    w.append(name, sw, name2, sw2, close);
  }
}

/** 自动丢肉（原版 battle_proc.cpp 战斗结束时）：身上图号 24000~24044 的道具（各种肉）丢在脚下 */
export function meatToDrop(items: ({ slot: number; gfx: number; name?: string; memo?: string } | null)[]): number[] {
  const water = hasMedicineWater(items);
  return items.filter((i) => i && i.slot >= 9 && i.gfx >= 24000 && i.gfx <= 24044 && !trialMeat(i.name) && !(water && medicineMeat(i.name ?? '', i.memo ?? ''))).map((i) => i!.slot);
}
