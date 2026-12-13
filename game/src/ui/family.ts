// 家族和家族银行的窗口：照原版客户端 system/field.cpp（左上「家族」钮的菜单）、system/login.cpp（服务端弹的家族窗）、
// system/menu.cpp（家族银行个人帐户）摆，图用方向 D 高清图（原版图号），字和坐标照原版源码。
//
// 协议（服务端 char/family.c、npc/npc_familyman.c、npc/npc_fmdengon.c、npc/npc_bankman.c；saac acfamily.c）：
//   客户端发 FM（94）：A|名|宠物格|精灵|主旨 成立；J|tempindex|index|名|sprite 申请加入；M|名|pid|职位 审核/踢人/设长老；
//     T|0或1 是否继续招人；S|F|页|0 家族列表；S|D|名|index|tempindex 家族详情；S|D2 我的家族；S|P 个人声望；
//     C|J|5 / C|J|-1 族长广播开/关；B|G|差额 个人帐户（正存负取）；B|T|差额 家族共同帐户；X|R|主旨 / X|P|宠物格 族长改主旨、换守护兽；
//     L|F|1 成员管理；L|L|1 邀请函；L|L|2 学习同意书；L|CHANGE|L 族长让位（Q|格|名 问对方，A|0或1|族长名|编号 对方回答）；D 家族布告栏
//   服务端回 FM（93）：S|F|总数|页|本页条数|「index 名 族长 声望 人数 tempindex 成立 收人」…；
//     S|D|tempindex|index|名|族长|族长脸|宠物名|宠物属性|人数|收人|主旨|精灵；B|G|个人存款；B|T|家族基金；C|J|频道
//   服务端弹窗 WN：14 成立家族、18 成员列表、19 家族留言板、20 家族之间留言板、21 据点、22 强者表、23 十大家族 / 自家声望、24 游乐场银行、
//     25 / 26 / 27 家族对战排程（时间表、选对手、申请表）、31 我的家族资料、32 族长让位选人、34 别人要把族长让给我、
//     43 十大气势家族、44 自己家族气势、45 挑战庄园排名（43~45 是 _NEW_MANOR_LAW，原版客户端分别借 23、22、WN 0 的画法）
//     （其余 WN 2 选单、WN 0 提示走普通对话框）
// 原版没开 _NEWFONT_：表格都是 sprintf 拼好的一整串定宽字（半角 7 点宽）画出来，这里用 mono() 照字节位置摆。
// 家族徽章（_FAMILYBADGE_）是私服的，不做。气势（_NEW_MANOR_LAW）服务端已开（补丁 0074），照原版 8.0 画。
import type { ServerWindow } from '../net/session.ts';
import { BTN } from '../net/session.ts';
import type { StatusStore } from '../net/status.ts';
import { escapeStr, toGbk, unescapeStr } from '../net/saproto.ts';
import { imgButton, meta, showBottomLine, uiUrl } from './skin.ts';
import { kit, FONT_PAL } from './panels.ts';

type Kit = ReturnType<typeof kit>;
export const WHITE = FONT_PAL[0], AQUA = FONT_PAL[1], YELLOW = FONT_PAL[4], GREEN = FONT_PAL[5], RED = FONT_PAL[6], GRAY = FONT_PAL[7], BLUE2 = FONT_PAL[8];
/** 职位（服务端 FMMEMBER_*，原版 pc.h） */
export const FM_JOB = { NONE: -1, MEMBER: 1, APPLY: 2, LEADER: 3, ELDER: 4 } as const;
const FM_JOB_NAME = ['未加入家族', '一般成员', '待 审 核', ' 族  长 ', ' 长  老 '];   // 原版 familyJobName（职位 <0 当 0）
const SPRITE_NAME = ['光明精灵', '黑暗精灵', ''];                                                           // 原版 familySpriteName
/** 石框窗底部的按钮（原版 gButtonList，按钮位从低到高） */
const BTN_TEXT: [number, string][] = [[BTN.OK, '确定'], [BTN.CANCEL, '取消'], [BTN.YES, '是'], [BTN.NO, '否'], [BTN.PREV, '上一页'], [BTN.NEXT, '下一页']];
const MAX_BANKGOLD = 10_000_000;     // 原版客户端 pc.h MAX_BANKGOLD（个人帐户存款上限）
const MAX_FMBANKGOLD = 100_000_000;  // MAX_FMBANKGOLD（家族帐户）
const MAX_PERSONAL_BANKGOLD = 50_000_000;   // MAX_PERSONAL_BANKGOLD（游乐场银行）
/** 身上现金上限：服务端 char_base.c CHAR_getMaxHaveGold（_FIX_MAX_GOLD，按转生次数） */
const maxGold = (trn: number) => [1_000_000, 2_000_000, 5_000_000, 10_000_000, 50_000_000][trn] ?? 100_000_000;

export const gbkLen = (s: string) => toGbk(s).length;
function cutGbk(s: string, max: number): string {
  let out = '', n = 0;
  for (const ch of s) { const b = ch.charCodeAt(0) < 0x80 ? 1 : 2; if (n + b > max) break; out += ch; n += b; }
  return out;
}
/** 按 GBK 字节宽度补空格（原版 sprintf 的 %-16s） */
const padGbk = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - gbkLen(s)));
/** 右对齐（原版 %16s / %12d） */
const padL = (s: string | number, n: number) => ' '.repeat(Math.max(0, n - gbkLen(String(s)))) + String(s);
/** 原版字一个半角宽 7 点（FONT_SIZE 14；成员列表职位栏命中框 +420 = 34 + 55 个半角 × 7 也对得上） */
const HW = 7;
/** 服务端在字段里又转义了一次的名字（原版 makeStringFromEscaped） */
const unesc = (s: string | undefined) => unescapeStr(s ?? '');
/** 原版 getStrSplit：按字节宽度折行 */
function splitGbk(text: string, width: number): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    let cur = '', n = 0;
    for (const ch of line) { const b = ch.charCodeAt(0) < 0x80 ? 1 : 2; if (n + b > width) { out.push(cur); cur = ''; n = 0; } cur += ch; n += b; }
    out.push(cur);
  }
  return out;
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** 一个原版窗口：石框（MakeWindowDisp 格数 × 64/48）或整张底图。at 是左上角（640 画面里的坐标，左边的窗口照放），'c' 是画面正中 */
export class SaWin {
  readonly box: HTMLDivElement;
  k: Kit;
  readonly key: string;
  constructor(host: HTMLElement, key: string, w: number, h: number, at: [number, number] | 'c', bg: number | 'stone') {
    this.key = key;
    this.box = el('div', 'fm-win sk-full');
    this.box.dataset.win = key;
    const s = this.box.style;
    s.width = `calc(var(--u) * ${w})`; s.height = `calc(var(--u) * ${h})`;
    if (at === 'c') { s.left = `calc(50% - var(--u) * ${w / 2})`; s.top = `calc(50% - var(--u) * ${h / 2})`; }
    else { s.left = `calc(var(--u) * ${at[0]})`; s.top = `calc(var(--u) * ${at[1]})`; }
    if (bg === 'stone') this.box.classList.add('fm-stone');
    else { this.box.classList.add('fm-bg'); s.backgroundImage = `url(${uiUrl(bg)})`; }
    host.appendChild(this.box);
    this.k = kit(this.box);
  }
  clear() {
    this.box.replaceChildren();
    if (this.box.classList.contains('fm-stone')) this.box.append(el('div', 'sk-win fm-frame'));
    this.k = kit(this.box);
  }
  /** 原版 StockDispBuffer 的图片钮：(ax, ay) 是画图锚点（图左上 = 锚点 + 图的偏移） */
  btn(up: number, down: number | null, ax: number, ay: number, label: string, tip: string, fn: () => void) {
    const b = imgButton(up, down, ax, ay, 'abs', label, tip, fn);
    this.box.append(b);
    return b;
  }
  /** 原版 StockFontBuffer 的字：(x, y) 左上角 */
  txt(t: string | number, x: number, y: number, color = WHITE, w = 0) {
    const s = this.k.txt(t, x, y, w || Math.max(16, gbkLen(String(t)) * 6.5 + 4), 'left', color);
    return s;
  }
  /** 原版的定宽字串（没开 _NEWFONT_ 时一整串 StockFontBuffer）：按空格切成几段，每段摆在它的字节位置 × 半角宽 */
  mono(t: string, x: number, y: number, color = WHITE) {
    let off = 0, start = 0, cur = '';
    const put = () => { if (cur) this.txt(cur, x + start * HW, y, color, gbkLen(cur) * 10 + 8).classList.add('pre'); cur = ''; };
    for (const ch of t) {
      if (ch === ' ') put(); else { if (!cur) start = off; cur += ch; }
      off += ch.charCodeAt(0) < 0x80 ? 1 : 2;
    }
    put();
  }
  /** 原版 MakeHitBox：一块能点的地方，指着时画框 */
  hit(x: number, y: number, w: number, h: number, tip: string, fn: () => void) {
    const s = this.k.pos(el('span', 'sv link'), x, y, w, h);
    s.onclick = (e) => { e.stopPropagation(); fn(); };
    s.onpointerenter = () => showBottomLine(tip);
    s.onpointerleave = () => showBottomLine('');
    this.box.append(s);
    return s;
  }
  /** 能点的字（原版 StockFontBuffer 最后一个参数 2）：指着时底部写说明 */
  link(t: string, x: number, y: number, color: string, tip: string, fn: (() => void) | null, w = 0) {
    const s = this.txt(t, x, y, fn ? color : GRAY, w);
    if (fn) {
      s.classList.add('link');
      s.onclick = (e) => { e.stopPropagation(); fn(); };
    }
    s.onpointerenter = () => showBottomLine(tip);
    s.onpointerleave = () => showBottomLine('');
    return s;
  }
  /** 黄字的文字钮（原版石框窗底部的“确定”“取消”…）：用普通按钮，皮肤层会换成按钮图 */
  tbtn(label: string, x: number, y: number, fn: () => void, enabled = true) {
    const b = el('button', 'fm-tb', label);
    b.type = 'button';
    b.disabled = !enabled;
    b.style.left = `calc(var(--u) * ${x})`; b.style.top = `calc(var(--u) * ${y})`;
    b.onclick = (e) => { e.stopPropagation(); fn(); };
    this.box.append(b);
    return b;
  }
  /** 一行输入框（原版 initStrBuffer）：max 是 GBK 字节数 */
  input(x: number, y: number, w: number, max: number, value: string, onChange: (v: string) => void, area = false, h = 14) {
    const i = area ? el('textarea', 'fm-input') : el('input', 'fm-input');
    i.value = value;
    i.spellcheck = false;
    this.k.pos(i, x, y, w, area ? h : 14);
    i.oninput = () => { const v = cutGbk(i.value.replace(/[|\\]/g, ''), max); if (v !== i.value) i.value = v; onChange(v); };
    i.onkeydown = (e) => { e.stopPropagation(); };
    i.onkeyup = (e) => e.stopPropagation();
    this.box.append(i);
    return i;
  }
  remove() { this.box.remove(); showBottomLine(''); }
}

interface FmListItem { index: number; name: string; leader: string; dp: number; num: number; temp: number; setup: number; accept: number }
interface FmDetail { temp: number; index: number; name: string; leader: string; face: number; pet: string; petAttr: string; num: number; join: number; rule: string; sprite: number }

export class FamilyUI {
  private host: HTMLElement;
  private s: StatusStore;
  private wins = new Map<string, SaWin>();
  /** 发 FM（家族消息） */
  onFM: (msg: string) => void = () => {};
  /** 回复服务端弹窗 */
  onReply: (w: ServerWindow, select: number, data: string) => void = () => {};
  /** 聊天栏写一行（原版 StockChatBufferLine / TK_recv） */
  onChat: (text: string) => void = () => {};
  onSe: (no: number) => void = () => {};
  onOpenChange: (open: boolean) => void = () => {};
  /** 自己的名字（成立家族窗写族长名） */
  myName: () => string = () => '';

  constructor(host: HTMLElement, status: StatusStore) {
    this.host = host;
    this.s = status;
  }
  /** Esc（ui/esc.ts 调）：关最后开的那个家族窗 */
  escapeTop() { const last = [...this.wins.keys()].pop(); if (last) this.escape(last); }

  get isOpen() { return this.wins.size > 0; }
  private open(key: string, w: number, h: number, at: [number, number] | 'c', bg: number | 'stone'): SaWin {
    const was = this.wins.size;
    this.wins.get(key)?.remove();
    const win = new SaWin(this.host, key, w, h, at, bg);
    win.clear();
    this.wins.set(key, win);
    if (!was) this.onOpenChange(true);
    return win;
  }
  close(key: string) {
    const w = this.wins.get(key);
    if (!w) return;
    w.remove();
    this.wins.delete(key);
    if (!this.wins.size) this.onOpenChange(false);
  }
  closeAll() { for (const k of [...this.wins.keys()]) this.close(k); }
  /** ESC：服务端弹的窗按“取消”回（原版 id=100 → WINDOW_BUTTONTYPE_CANCEL） */
  private escapeHooks = new Map<string, () => void>();
  private escape(key: string) {
    const f = this.escapeHooks.get(key);
    this.onSe(203);
    if (f) f(); else this.close(key);
  }

  // ======================== 左上「家族」钮 ========================
  /** 原版 field.cpp FIELD_FUNC_CHANNEL：没家族就说“请先加入家族。”并要个人声望；有家族开菜单窗 */
  toggleMenu() {
    if (this.wins.has('menu')) { this.close('menu'); this.close('leader'); this.onSe(203); return; }
    if (!this.s.family.name) {
      this.onChat('请先加入家族。');
      this.onFM('S|P');
      return;
    }
    this.onSe(202);
    this.renderMenu();
  }
  get menuOpen() { return this.wins.has('menu'); }

  /** 菜单窗 joinChannelWN（field.cpp 5104，_FM_MODIFY）：2×5 格石框在 (20,30) */
  private renderMenu() {
    const w = this.open('menu', 128, 240, [20, 30], 'stone');
    const f = this.s.family;
    const lead = f.job === FM_JOB.LEADER || f.job === FM_JOB.ELDER;
    w.txt(f.name, 7, 30, GREEN, 114).style.textAlign = 'center';
    w.link(' 家族资料 ', 25, 65, WHITE, '查看家族详细资料。', () => this.onFM('S|D2'));
    w.link(' 族长功能 ', 25, 101, WHITE, '族长专用功能。', lead ? () => { this.onSe(203); this.renderLeader(); } : null);
    w.link('家族布告栏', 25, 137, WHITE, '使用家族布告栏功能。', () => { this.onFM('D'); this.closeMenus(); });
    w.link(' 关闭广播 ', 25, 173, WHITE, '关闭族长广播功能。', lead ? () => { this.onFM('C|J|-1'); this.onFM('S|SELF'); this.closeMenus(); } : null);
    w.btn(26042, null, 65, 213, '关闭', '离开聊天频道选单。', () => { this.onSe(203); this.closeMenus(); });
  }
  private closeMenus() { this.close('leader'); this.close('menu'); }

  /** 族长功能窗 leaderFuncWN（field.cpp 5517）：2×5 格石框在 (160,30)。长老多一项学习同意书，广播和让位是灰的 */
  private renderLeader() {
    const w = this.open('leader', 128, 240, [160, 30], 'stone');
    const f = this.s.family;
    const leader = f.job === FM_JOB.LEADER;
    const go = (msg: string) => () => { this.onFM(msg); this.closeMenus(); this.onSe(203); };
    w.link('  族长广播  ', 22, 65, leader && f.channel === 5 ? YELLOW : WHITE, '族长对全星系的族员广播。', leader ? go('C|J|5') : null);
    w.link('家族成员管理', 22, 101, WHITE, '家族成员列表。', go('L|F|1'));
    w.link(' 家族邀请函 ', 22, 137, WHITE, '制作家族参观邀请函。', go('L|L|1'));
    if (leader) w.link('  族长让位  ', 22, 173, WHITE, '把族长的位子交给别的成员。', go('L|CHANGE|L'));
    else {
      w.link(' 学习同意书 ', 22, 173, WHITE, '制作学习骑乘同意书。', go('L|L|2'));
      w.link('  族长让位  ', 22, 209, WHITE, '', null);
    }
  }

  // ======================== 服务端的 FM 消息 ========================
  handleFM(f: string[]) {
    const [a, b] = f;
    if (a === 'S' && b === 'F') this.showList(f);
    else if (a === 'S' && b === 'D') this.showDetail(f);
    else if (a === 'B' && b === 'G') this.showBank(+f[2] || 0);
    else if (a === 'B' && b === 'T') this.showFmBank(+f[2] || 0);
    else if (a === 'C' && b === 'J') this.s.family.channel = parseInt(f[2] ?? '-1', 10);
  }

  // ======================== 服务端弹窗 ========================
  /** DialogUI.special 用：是家族的窗就接手 */
  handle(w: ServerWindow): boolean {
    switch (w.type) {
      case 14: this.showAdd(w); return true;
      case 18: this.showMembers(w); return true;
      case 19: case 20: this.showDengon(w); return true;
      case 21: this.showTable(w); return true;
      case 22: this.showTop(w, 0); return true;
      case 44: this.showTop(w, 1); return true;   // 原版 FMWindowType4(1)
      case 23: this.showDp(w, 0); return true;
      case 43: this.showDp(w, 1); return true;    // 原版 FMWindowType3(1)
      case 45: this.showManorRank(w); return true;
      case 24: this.showGambleBank(w); return true;
      case 25: this.showPkList(w); return true;
      case 26: this.showPkSelect(w); return true;
      case 27: this.showPkDetail(w); return true;
      case 31: this.showMine(w); return true;
      case 32: this.showLeaderSelect(w); return true;
      case 34: this.showLeaderAsk(w); return true;
      case 1020: case 1021: return false;   // 庄园时间表：原版 8.0 客户端没有这两个窗，交给普通对话框当文字显示
    }
    return false;
  }

  /** 成立家族 FAMILYADD（login.cpp initFamilyAddWN / familyAddWN）：底图 26239（571×295）在画面正中 */
  private add = { name: '', rule: '', elf: 2, pet: -1, w: null as ServerWindow | null };
  private showAdd(sw: ServerWindow) {
    this.add = { name: '', rule: '', elf: 2, pet: this.s.pets.findIndex((p) => !!p), w: sw };
    this.renderAdd();
  }
  private renderAdd() {
    const w = this.open('add', 572, 294, 'c', 26239);
    const a = this.add;
    w.input(100, 40, 160, 16, a.name, (v) => { a.name = v; }).placeholder = '家族名称';
    w.txt(this.myName(), 100, 70);
    w.txt('无', 100, 100);
    if (this.s.face) w.k.sprite(this.s.face, 312, 79);
    w.link(`  ${SPRITE_NAME[a.elf] || '（点这里选）'}  `, 436, 36, WHITE, '守护精灵：点一下在光明精灵和黑暗精灵之间换。', () => { a.elf = a.elf === 0 ? 1 : 0; this.onSe(217); this.renderAdd(); });
    const p = a.pet >= 0 ? this.s.pets[a.pet] : null;
    w.txt(p ? ` ${p.freeName || p.name}` : '', 436, 80);
    if (p) w.k.sprite(p.gfx, 460, 240);
    const flip = (d: number) => () => {
      for (let n = 1; n <= 5; n++) { const i = (((a.pet < 0 ? 0 : a.pet) + d * n) % 5 + 5) % 5; if (this.s.pets[i]) { a.pet = i; break; } }
      this.onSe(217); this.renderAdd();
    };
    w.btn(26180, 26181, 435, 270, '上一只', '换一只守护兽。', flip(-1));
    w.btn(26182, 26183, 495, 270, '下一只', '换一只守护兽。', flip(1));
    w.input(82, 162, 278, 120, a.rule, (v) => { a.rule = v; }, true, 88).placeholder = '家族主旨（最多 60 个字）';
    w.btn(26093, null, 90, 274, '确定', '成立家族。', () => {
      const why = !a.name ? '请输入家族名称！' : !a.rule ? '请输入家族主旨！' : a.elf === 2 ? '请选择守护精灵！' : !p ? '请选择家族守护兽！' : '';
      if (why) { this.onChat(why); this.onSe(220); return; }
      this.onFM(`A|${escapeStr(a.name)}|${a.pet}|${a.elf}|${escapeStr(a.rule)}`);
      this.close('add');
    });
    w.btn(26096, null, 270, 274, '离开', '不成立了。', () => { this.onSe(203); this.close('add'); });
    this.escapeHooks.set('add', () => this.close('add'));
  }

  /** 家族列表（login.cpp familyListWN，数据走 FM S|F）：7×8 格石框在正中，一页 10 个 */
  private list = { total: 0, page: 1, items: [] as FmListItem[] };
  private showList(f: string[]) {
    const items: FmListItem[] = [];
    for (const e of f.slice(5)) {
      const t = e.trim().split(/\s+/);
      if (t.length < 8) continue;
      items.push({ index: +t[0], name: t[1], leader: t[2], dp: +t[3] || 0, num: +t[4] || 0, temp: +t[5], setup: +t[6], accept: +t[7] });
    }
    this.list = { total: +f[2] || 0, page: +f[3] || 1, items };
    const w = this.open('list', 448, 384, 'c', 'stone');
    const pages = Math.max(1, Math.ceil(this.list.total / 10));
    const go = (p: number) => () => { const np = Math.min(pages, Math.max(1, p)); if (np === this.list.page) return; this.onSe(217); this.onFM(`S|F|${np}|0`); };
    w.txt('家族列表', 190, 20, WHITE);
    w.txt(`${String(this.list.page).padStart(3)} / ${String(pages).padStart(3)} 页`, 100, 60);
    w.btn(26184, 26185, 36, 68, '往前 10 页', '往前翻 10 页。', go(this.list.page - 10));
    w.btn(26180, 26181, 76, 68, '上一页', '上一页。', go(this.list.page - 1));
    w.btn(26182, 26183, 226, 68, '下一页', '下一页。', go(this.list.page + 1));
    w.btn(26186, 26187, 266, 68, '往后 10 页', '往后翻 10 页。', go(this.list.page + 10));
    w.txt('[家 族 名 称]    [族  长]       [人数] [家族声望]', 25, 90, WHITE, 400);
    items.forEach((it, i) => {
      const n = (this.list.page - 1) * 10 + i + 1;
      const color = !it.accept ? AQUA : !it.setup ? GREEN : WHITE;
      const line = `${String(n).padStart(4)}: ${padGbk(it.name, 16)} ${padGbk(it.leader, 16)} ${String(it.num).padStart(6)} ${String(Math.floor(it.dp / 100)).padStart(10)}`;
      w.link(line, 15, 110 + i * 20, color, `看「${it.name}」的资料。`, () => { this.onSe(217); this.onFM(`S|D|${escapeStr(it.name)}|${it.index}|${it.temp}`); }, 420).classList.add('pre');
    });
    w.btn(26096, null, 220, 350, '离开', '关掉家族列表。', () => { this.onSe(203); this.close('list'); });
  }

  /** 家族详情（login.cpp familyDetailWN，数据走 FM S|D）：同一张 26239。自己没家族、对方收人：加入/离开；族长看自己家族：能改主旨、换守护兽 */
  private detail: FmDetail | null = null;
  private showDetail(f: string[]) {
    const d: FmDetail = { temp: +f[2], index: +f[3], name: f[4] ?? '', leader: f[5] ?? '', face: +f[6] || 0, pet: f[7] ?? '', petAttr: f[8] ?? '', num: +f[9] || 0, join: +f[10] || 0, rule: f[11] ?? '', sprite: +f[12] || 0 };
    this.detail = d;
    const w = this.open('detail', 572, 294, 'c', 26239);
    const my = this.s.family;
    const mine = my.name === d.name && my.job === FM_JOB.LEADER;
    let rule = d.rule;
    w.txt(d.name, 100, 40); w.txt(d.leader, 100, 70); w.txt(`${d.num} 人`, 100, 100);
    if (d.face) w.k.sprite(d.face, 306, 76);
    w.txt(`  ${SPRITE_NAME[d.sprite] ?? ''}  `, 436, 36);
    w.txt(` ${d.pet}`, 436, 80);
    const [gfx, atk, def, agi] = d.petAttr.split(' ').map((v) => +v || 0);
    if (gfx) w.k.sprite(gfx, 460, 240);
    if (atk || def || agi) w.txt(`攻${atk} 防${def} 敏${agi}`, 380, 110, WHITE, 180);
    if (mine) {
      w.input(82, 162, 278, 120, rule, (v) => { rule = v; }, true, 88);
      w.btn(26093, null, 90, 274, '确定', '把改过的主旨存起来。', () => { if (rule !== d.rule && rule) this.onFM(`X|R|${escapeStr(rule)}`); this.onSe(203); this.close('detail'); });
      w.btn(26241, 26242, 270, 274, '离开', '不改了。', () => { this.onSe(203); this.close('detail'); });
    } else {
      const ruleBox = w.k.pos(el('div', 'sv memo'), 82, 162, 278, 90);
      ruleBox.textContent = d.rule;
      w.box.append(ruleBox);
      if (!my.name && d.join === 1) {
        w.btn(26243, 26244, 90, 274, '加入', '申请加入这个家族。', () => { this.onFM(`J|${d.temp}|${d.index}|${escapeStr(d.name)}|${d.sprite}`); this.onSe(203); this.close('detail'); });
        w.btn(26241, 26242, 270, 274, '离开', '不加入。', () => { this.onSe(203); this.close('detail'); });
      } else {
        if (my.name && my.name !== d.name && d.join === 1) w.txt('你已经加入其他家族了喔！', 82, 255, YELLOW, 280);
        w.btn(26241, 26242, 180, 274, '离开', '关掉。', () => { this.onSe(203); this.close('detail'); });
      }
    }
  }

  /** 我的家族资料 WN 31（login.cpp mineFamilyDetailWN）：7×6 格石框在正中 */
  private showMine(sw: ServerWindow) {
    const t = sw.text.split('|');
    const w = this.open('mine', 448, 288, 'c', 'stone');
    const sprite = +t[7] || 0;
    w.txt('家族资料', 190, 20);
    w.txt(`家族名称：${t[0] ?? ''}`, 30, 60, WHITE, 200); w.txt(`族长名称：${t[2] ?? ''}`, 240, 60, WHITE, 200);
    w.txt(`家族人数：${+t[1] || 0}`, 30, 90, WHITE, 200); w.txt(`守护精灵：${SPRITE_NAME[sprite] ?? ''}`, 240, 90, WHITE, 200);
    w.txt(`声望排名：${+t[3] || 0}`, 30, 120, WHITE, 200); w.txt(`家族声望：${+t[4] || 0}`, 240, 120, WHITE, 200);
    w.txt(`家族职位：${FM_JOB_NAME[Math.max(0, +t[6] || 0)] ?? ''}`, 30, 150, WHITE, 200).classList.add('pre'); w.txt(`个人声望：${+t[5] || 0}`, 240, 150, WHITE, 200);
    // _NEW_MANOR_LAW：右栏再两行气势（服务端 family.c D2 末尾两栏，已经 /100）
    w.txt(`家族气势：${+t[9] || 0}`, 240, 180, WHITE, 200);
    w.txt(`个人气势：${+t[10] || 0}`, 240, 210, WHITE, 200);
    w.txt('家族踢馆：', 30, 180);
    w.txt(t[8] ?? '', 30, 230, WHITE, 390);
    const bye = () => { this.close('mine'); this.onReply(sw, BTN.OK, ''); };
    w.link('  离开  ', 180, 250, YELLOW, '关掉家族资料。', () => { this.onSe(203); bye(); });
    this.escapeHooks.set('mine', bye);
  }

  /** 成员列表 WN 18（login.cpp initFMWindowType / FMWindowType，_FM_MODIFY + _NEW_MANOR_LAW）：9×8 格石框在正中。
   *  前 10 行是成员 pid|名|等级|在线|声望|长老标记|职位|星球|气势，拼成 "%-9s%-18s%3s%12s%12s%10s%7s" 画在 (34, 31+(i+3)×21)；
   *  第 11 行是“是否继续召募”。职位栏命中框 (420, 18+(i+3)×21) 宽 70 高 20（族长、长老才能点） */
  private members: { w: ServerWindow; idx: number; rows: { pid: number; name: string; lv: number; online: number; dp: number; elder: number; job: number; gs: number; mom: string }[]; accept: number; title: string } | null = null;
  private showMembers(sw: ServerWindow) {
    const lines = sw.text.split('\n');
    const rows = lines.slice(0, 10).filter((l) => l.trim()).map((l) => {
      const p = l.split('|');
      return { pid: +p[0], name: unesc(p[1]), lv: +p[2] || 0, online: +p[3] || 0, dp: +p[4] || 0, elder: +p[5] || 0, job: parseInt(p[6] ?? '0', 10), gs: +p[7] || 0, mom: p[8] ?? '' };
    });
    const last = (lines[10] ?? '').split('|');
    this.members = { w: sw, idx: +last[1] || 0, rows, accept: +last[2] || 0, title: unesc(last[0]) };
    this.renderMembers();
  }
  private renderMembers(duty: number | null = null, ask: number | null = null) {
    const m = this.members!;
    const sw = m.w;
    const me = this.s.family.job;
    const W = 9 * 64;
    const w = this.open('members', W, 384, 'c', 'stone');
    w.mono('                         ‘家族成员列表’', 34, 21, YELLOW);
    w.mono('‘状态’‘ 成 员 姓 名 ’            ‘等级’‘个人声望’‘个人气势’‘加入’', 24, 63, YELLOW);
    const send = (id2: number, val: number) => {
      const r = m.rows[id2 - 1];
      if (id2 <= 10 && r) this.onFM(`M|${escapeStr(r.name)}|${r.pid}|${val}`);
      if (id2 === 11) this.onFM(`T|${val}`);
      if (val === FM_JOB.NONE || val === FM_JOB.MEMBER || val === 0) this.onReply(sw, 0, `${m.idx}|${id2}|${val}`);
      this.close('members'); this.close('duty'); this.close('yesno');
    };
    m.rows.forEach((r, i) => {
      const color = r.job === FM_JOB.APPLY ? BLUE2 : r.job === FM_JOB.NONE ? RED : WHITE;
      const job = r.job === 1 ? '一般族员' : r.job === 3 ? '族    长' : r.job === 4 ? '长    老' : r.job === 2 ? '申请加入' : '退    出';
      const gs = r.gs > 0 ? String(r.gs) : '无';   // 原版按星球编号查星球名；网页版只有一个星球，照编号写
      w.mono(padGbk(r.online > 0 ? 'OnLine' : 'OffLine', 9) + padGbk(r.name, 18) + padL(r.lv, 3) + padL(r.dp, 12) + padL(r.mom, 12) + padL(job, 10) + padL(gs, 7),
        34, 31 + (i + 3) * 21, color);
      // 能改职位：族长改除自己外的人；长老只能改一般成员和申请加入的人
      const can = (me === FM_JOB.LEADER && r.job > 0 && r.job !== FM_JOB.LEADER) || (me === FM_JOB.ELDER && (r.job === FM_JOB.MEMBER || r.job === FM_JOB.APPLY));
      if (can) w.hit(420, 18 + (i + 3) * 21, 70, 20, '点一下改这个人的职位（审核、设长老、请他退出）。', () => { this.onSe(217); this.renderMembers(i + 1); });
    });
    const canAcc = me === FM_JOB.LEADER || me === FM_JOB.ELDER;
    w.mono(` ${padGbk(m.title || '是否继续召募家族人员', 20)}                         ${m.accept ? '继续召募' : '中止召募'}`, 34, 31 + 13 * 21, m.accept ? GREEN : RED);
    if (canAcc) w.hit(25, 28 + 13 * 21, 405, 20, '点一下切换：要不要继续收新成员。', () => send(11, m.accept ? 0 : 1));
    // 底部按钮：按钮位最多 4 个，等距排开（原版 btnLoc）
    const bits = BTN_TEXT.filter(([b]) => sw.buttons & b).slice(0, 4);
    const step = W / (bits.length + 1);
    bits.forEach(([b, t], i) => w.tbtn(t, step * (i + 1) - 27, 335, () => { this.close('members'); this.onReply(sw, b, `${m.idx}|0|0`); }));
    this.escapeHooks.set('members', () => { this.close('members'); this.onReply(sw, BTN.CANCEL, `${m.idx}|0|0`); });
    // 选职位（fmselectdetuyWindow：3×5 格石框在 (200,100)）
    if (duty != null) {
      const r = m.rows[duty - 1];
      const d = this.open('duty', 192, 240, [200, 100], 'stone');
      d.txt(r.name, 20, 30, GREEN, 150);
      const opts: [string, number, boolean][] = [['一般族员', FM_JOB.MEMBER, true], ['退    出', FM_JOB.NONE, true], ['长    老', FM_JOB.ELDER, me === FM_JOB.LEADER], ['取    消', 0, true]];
      opts.forEach(([t, v, ok], i) => d.link(t, 60, 80 + i * 30, WHITE, '', ok ? () => {
        this.onSe(217);
        if (!v) { this.close('duty'); return; }
        if (v === FM_JOB.NONE) { this.close('duty'); this.renderMembers(null, duty); return; }
        send(duty, v);
      } : null, 80));
      this.escapeHooks.set('duty', () => this.close('duty'));
    }
    // 请他退出前再问一次（fmYesNoWindow：5×2 格石框）
    if (ask != null) {
      const r = m.rows[ask - 1];
      const y = this.open('yesno', 320, 96, 'c', 'stone');
      y.txt(`确定要让 ${r.name} 退出家族吗？`, 30, 24, WHITE, 260);
      y.tbtn('是', 80, 60, () => send(ask, FM_JOB.NONE));
      y.tbtn('否', 200, 60, () => { this.onSe(203); this.close('yesno'); });
      this.escapeHooks.set('yesno', () => this.close('yesno'));
    }
  }

  /** 家族留言板 WN 19 / 家族之间留言板 WN 20（login.cpp FMWindowType1）：9×9 格石框，一页 7 条，下面一行输入 */
  private showDengon(sw: ServerWindow) {
    const lines = sw.text.split('\n');
    const idx = parseInt(lines[7] ?? '0', 10) || 0;
    const w = this.open('dengon', 576, 432, 'c', 'stone');
    w.txt(sw.type === 19 ? '‘家 族 留 言 板’' : '‘家族之间留言板’', 200, 25, GREEN, 200);
    for (let i = 0; i < 7; i++) {
      const p = (lines[i] ?? '').split('|');
      if (!lines[i]) continue;
      const meta = p.length > 1 ? p.pop()! : '';
      w.txt(p.join('|'), 27, 66 + i * 40, WHITE, 520);
      if (meta) w.txt(meta, 327, 86 + i * 40, YELLOW, 220);
    }
    let text = '';
    const inp = w.input(27, 356, 522, 58, '', (v) => { text = v; });
    inp.placeholder = sw.type === 20 ? '在这里写留言（只有族长能发）' : '在这里写留言，按确定送出';
    setTimeout(() => inp.focus(), 0);
    const bits = BTN_TEXT.filter(([b]) => sw.buttons & b).slice(0, 4);
    const step = 576 / (bits.length + 1);
    bits.forEach(([b, t], i) => w.tbtn(t, step * (i + 1) - 27, 384, () => {
      if (b === BTN.OK && !text) return;   // 原版：按确定时输入框是空的就不发
      this.close('dengon');
      this.onReply(sw, b, `${idx}|${escapeStr(text)}`);
    }));
    this.escapeHooks.set('dengon', () => { this.close('dengon'); this.onReply(sw, BTN.CANCEL, `${idx}|`); });
  }

  /** 据点 21、强者表 22、自家声望 23：原版是几张石框表格窗，这里照服务端给的文字一行一行写，点行回行号 */
  private showTable(sw: ServerWindow) {
    const lines = sw.text.split('\n');
    const title = sw.type === 21 ? '‘家族据点申请列表’' : sw.type === 22 ? '‘史上最强之家族强者排行榜’' : '‘自家声望’';
    const w = this.open('table', 640, 336, 'c', 'stone');
    w.txt(title, 220, 20, YELLOW, 260);
    lines.forEach((l, i) => { if (i < 13) w.txt(l.replace(/\|/g, '  '), 24, 50 + i * 20, WHITE, 590).classList.add('pre'); });
    const bits = BTN_TEXT.filter(([b]) => sw.buttons & b).slice(0, 4);
    const step = 640 / (bits.length + 1);
    const done = (b: number) => { this.close('table'); this.onReply(sw, b, '0|0'); };
    if (!bits.length) bits.push([BTN.CANCEL, '取消']);
    bits.forEach(([b, t], i) => w.tbtn(t, step * (i + 1) - 27, 300, () => done(b)));
    this.escapeHooks.set('table', () => done(BTN.CANCEL));
  }

  /** 石框窗底部的黄字按钮（原版 btnLoc：w = 宽格数×64/(钮数+1)，第 i 个在 w×(i+1)-27） */
  private bottomBtns(w: SaWin, sw: ServerWindow, width: number, y: number, fn: (b: number) => void) {
    const bits = BTN_TEXT.filter(([b]) => sw.buttons & b).slice(0, 4);
    const step = width / (bits.length + 1);
    bits.forEach(([b, t], i) => w.tbtn(t, step * (i + 1) - 27, y, () => fn(b)));
  }

  /** 强者表 WN 22（king 0，原版 FMWindowType4(0)）、自己家族气势 WN 44（king 1，FMWindowType4(1)）。
   *  king 0：10×7 格，行 "index|名次|家族|族长|综合声望|家族总声望|1(自己家)"，拼 " %-7s%-18s%-16s%13d%12d%14d"；
   *  king 1：8×7 格，一行 "index|名次|家族|族长|家族气势|个人气势"，拼 "%-7s%-16s%-16s%8d%12d"（原版表头只写到“家族总气势”）。
   *  行画在 (40, 14+(i+3)×21)；有自己家那行时别的行灰字。按钮回 "第11行|0" */
  private showTop(sw: ServerWindow, king: 0 | 1) {
    const lines = sw.text.split('\n');
    const idx = parseInt(lines[10] ?? '0', 10) || 0;
    const W = (king ? 8 : 10) * 64;
    const w = this.open('top', W, 336, 'c', 'stone');
    let mark = 0;
    const rows = lines.slice(0, 10).map((l, i) => {
      if (!l) return '';
      const t = l.split('|');
      if (king === 0) {
        const sum = parseInt(t[4] ?? '', 10) || 0, tal = parseInt(t[5] ?? '', 10) || 0;
        if (t[6] === '1') mark = i;
        return ' ' + padGbk(t[1] ?? '', 7) + padGbk(unesc(t[2]), 18) + padGbk(unesc(t[3]), 16) + padL(sum, 13) + padL(tal - sum, 12) + padL(tal, 14);
      }
      return padGbk(t[1] ?? '', 7) + padGbk(unesc(t[2]), 16) + padGbk(unesc(t[3]), 16) + padL(parseInt(t[4] ?? '', 10) || 0, 8) + padL(parseInt(t[5] ?? '', 10) || 0, 12);
    });
    if (king === 0) {
      w.mono('‘史上最强之家族强者排行榜’', 235, 21, YELLOW);
      w.mono('‘名次’ ‘家  族  名  称’ ‘族  长  名  称’ ‘综合声望’‘成员声望’‘家族总声望’', 25, 16 + 2 * 21, GREEN);
    } else {
      w.mono('‘史上最强之家族强者排行榜’', 155, 21, YELLOW);
      w.mono('‘名次’‘家 族 名 称’     ‘族 长 名 称’    ‘家族总气势’', 25, 16 + 2 * 21, GREEN);
    }
    rows.forEach((r, i) => { if (r) w.mono(r, 40, 14 + (i + 3) * 21, mark && mark !== i ? GRAY : WHITE); });
    this.onSe(202);
    const done = (b: number) => { this.close('top'); this.onReply(sw, b, `${idx}|0`); };
    this.bottomBtns(w, sw, W, 295, done);
    this.escapeHooks.set('top', () => done(BTN.CANCEL));
  }

  /** 十大 xx 家族 / 自家声望 WN 23（king 0，原版 FMWindowType3(0)）、十大气势家族 WN 43（king 1，FMWindowType3(1)）：8×7 格。
   *  行 "index|名次|家族|族长|声望或气势[|1]"，拼 " %-9s%-19s%-17s%12s" 画在 (58, 14+(i+3)×21)；表头最后一栏 声望值 / 气势值 */
  private showDp(sw: ServerWindow, king: 0 | 1) {
    const lines = sw.text.split('\n');
    const idx = parseInt(lines[10] ?? '0', 10) || 0;
    const w = this.open('dp', 512, 336, 'c', 'stone');
    let mark = 0;
    const rows = lines.slice(0, 10).map((l, i) => {
      if (!l) return '';
      const t = l.split('|');
      if (t[5] === '1') mark = i;
      return ' ' + padGbk(t[1] ?? '', 9) + padGbk(unesc(t[2]), 19) + padGbk(unesc(t[3]), 17) + padL(t[4] ?? '', 12);
    });
    w.mono('                  ‘史上最强之家族强者排行榜’', 34, 21, YELLOW);
    w.mono(`‘名 次’ ‘家  族  名  称’ ‘族  长  名  称’  ‘家族${king ? '气势' : '声望'}值’`, 39, 16 + 2 * 21, GREEN);
    rows.forEach((r, i) => { if (r) w.mono(r, 58, 14 + (i + 3) * 21, mark && mark !== i ? GRAY : WHITE); });
    this.onSe(202);
    const done = (b: number) => { this.close('dp'); this.onReply(sw, b, `${idx}|0`); };
    this.bottomBtns(w, sw, 512, 295, done);
    this.escapeHooks.set('dp', () => done(BTN.CANCEL));
  }

  /** 挑战庄园排名 WN 45（npc_manorsman.c）：原版客户端当普通文字窗（initServerWindowType0 + serverWindowType0(2)），只是高 7 格。
   *  7×7 格石框，一行 40 个半角折行，第 i 行在 (44, 28+20i)，最多 13 行；按钮回按钮位、数据空；ESC 只关窗不回 */
  private showManorRank(sw: ServerWindow) {
    const w = this.open('manorrank', 448, 336, 'c', 'stone');
    splitGbk(sw.text, 40).slice(0, 13).forEach((l, i) => { if (l) w.mono(l, 44, 28 + 20 * i); });
    this.onSe(202);
    this.bottomBtns(w, sw, 448, 20 * 13 + 28 + 8, (b) => { this.close('manorrank'); this.onReply(sw, b, ''); });
  }

  // ======================== 家族对战排程（npc_scheduleman.c；原版 login.cpp 13615~14066） ========================
  /** 时间表 WN 25（FMPKListWN）：8×8 格。数据 "现在时刻|" 后 4 段 "开战时刻|挑战家族|受邀家族|准备分钟|人数|状态|胜利条件"。
   *  状态 -1 新增、0 修改、1 接受、2 设定中、3 等待回答、4 已排定；新增 / 修改 / 接受只有族长能点，点了回 OK + 开战时刻。ESC 只关窗不回 */
  private showPkList(sw: ServerWindow) {
    const t = sw.text.split('|');
    const now = parseInt(t[0] ?? '0', 10) || 0;
    const w = this.open('pklist', 512, 384, 'c', 'stone');
    const leader = this.s.family.job === FM_JOB.LEADER;
    const STATUS = [' 新  增 ', ' 修  改 ', ' 接  受 ', '设 定 中', '等待回答', '已 排 定'];
    const WIN_STR = ['乱斗生存战', '满场打飞战'];
    w.txt('家族对战时间表', 200, 30);
    w.txt(`目前时间： ${Math.floor(now / 100)}:${now % 100}`, 360, 45, WHITE, 140);
    w.mono(`${padL('开战时间', 10)}  ${padL('挑战家族', 16)}  ${padL('受邀家族', 16)}  ${padL('准备时间', 8)}  ${padL('参加人数', 8)}`, 20, 70);
    const pick = (time: string) => () => { this.onSe(217); this.close('pklist'); this.onReply(sw, BTN.OK, time); };
    for (let i = 0; i < 4; i++) {
      const f = t.slice(1 + i * 7, 8 + i * 7);
      if (f[0] == null || f[0] === '') continue;
      const pk = parseInt(f[0], 10) || 0;
      const when = pk >= 10000 ? `明天 ${Math.floor((pk - 10000) / 100)}:00` : `今天 ${Math.floor(pk / 100)}:00`;
      const flag = parseInt(f[5] ?? '-1', 10);
      if (flag !== -1) {
        const color = flag === 0 || flag === 1 ? YELLOW : flag === 2 || flag === 3 ? GREEN : RED;
        const can = (flag === 0 || flag === 1) && leader;
        w.mono(`${padL(when, 10)}  ${padL(unesc(f[1]), 16)}  ${padL(unesc(f[2]), 16)}  ${padL(+f[3] || 0, 4)}分钟  ${padL(+f[4] || 0, 6)}人`, 20, 106 + i * 60, color);
        w.txt(`胜利条件： ${WIN_STR[+f[6] || 0] ?? ''}`, 50, 130 + i * 60, color, 200);
        if (can) w.link(STATUS[flag + 1] ?? '', 400, 130 + i * 60, color, flag === 0 ? '修改这一场的条件。' : '接受这一场挑战。', pick(f[0]), 60).classList.add('pre');
        else w.txt(STATUS[flag + 1] ?? '', 400, 130 + i * 60, color, 60).classList.add('pre');
      } else {
        w.mono(padL(when, 10), 20, 106 + i * 60);
        if (leader) w.link(STATUS[0], 400, 130 + i * 60, WHITE, '在这个时段约一场家族对战。', pick(f[0]), 60).classList.add('pre');
        else w.txt(STATUS[0], 400, 130 + i * 60, WHITE, 60).classList.add('pre');
      }
    }
    this.onSe(202);
    this.bottomBtns(w, sw, 512, 384 - 40, (b) => { this.close('pklist'); this.onReply(sw, b, ''); });
  }

  /** 选对手 WN 26（FMPKSelectWN）：4×8 格。数据 "个数|fmindex|名|…"（服务端个数总写 8，空的名字不画）；点名字回 OK + "fmindex|名" */
  private showPkSelect(sw: ServerWindow) {
    const t = sw.text.split('|');
    const n = Math.min(8, parseInt(t[0] ?? '0', 10) || 0);
    const w = this.open('pksel', 256, 384, 'c', 'stone');
    w.txt('请选择想挑战的家族：', 30, 40, WHITE, 200);
    for (let i = 0; i < n; i++) {
      const idx = t[1 + i * 2], name = unesc(t[2 + i * 2]);
      if (!name) continue;
      w.link(padGbk(name, 16), 40, 90 + i * 30, WHITE, `向「${name}」下战书。`, () => {
        this.onSe(217); this.close('pksel'); this.onReply(sw, BTN.OK, `${parseInt(idx ?? '', 10) || 0}|${escapeStr(name)}`);
      }, 16 * HW).classList.add('pre');
    }
    this.onSe(202);
    this.bottomBtns(w, sw, 256, 384 - 56, (b) => { this.close('pksel'); this.onReply(sw, b, ''); });
  }

  /** 申请表 WN 27（FMPKDetailWN）：6×8 格。数据 "开战时刻|挑战家族|受邀家族|准备分钟|人数|胜利条件"；准备时间 1~40、人数 1~50 用上下钮
   *  （26188 / 26190，在 (190, 98+80) / (230, …)），点胜利条件在两种之间换；按钮回 "时刻|挑战|受邀|准备|人数|条件" */
  private showPkDetail(sw: ServerWindow) {
    const t = sw.text.split('|');
    const d = { time: t[0] ?? '', atk: unesc(t[1]), def: unesc(t[2]), ready: parseInt(t[3] ?? '', 10) || 0, member: parseInt(t[4] ?? '', 10) || 0, win: (parseInt(t[5] ?? '', 10) || 0) ? 1 : 0 };
    const WIN_STR = ['乱斗生存战', '满场打飞战'];
    this.onSe(202);
    const draw = () => {
      const w = this.open('pkdetail', 384, 384, 'c', 'stone');
      w.txt('家族对战申请表', 140, 30);
      w.txt(`挑战家族： ${d.atk}`, 40, 90, WHITE, 300);
      w.txt(`受邀家族： ${d.def}`, 40, 130, WHITE, 300);
      w.txt(`准备时间： ${d.ready} 分钟`, 40, 170, WHITE, 140);
      w.btn(26188, 26189, 190, 178, '加', '准备时间加 1 分钟。', () => { d.ready = d.ready >= 40 ? 1 : d.ready + 1; draw(); });
      w.btn(26190, 26191, 230, 178, '减', '准备时间减 1 分钟。', () => { d.ready = d.ready <= 1 ? 40 : d.ready - 1; draw(); });
      w.txt(`参加人数： ${d.member} 人`, 40, 210, WHITE, 140);
      w.btn(26188, 26189, 190, 218, '加', '参加人数加 1。', () => { d.member = d.member >= 50 ? 1 : d.member + 1; draw(); });
      w.btn(26190, 26191, 230, 218, '减', '参加人数减 1。', () => { d.member = d.member <= 1 ? 50 : d.member - 1; draw(); });
      w.link(`胜利条件： ${WIN_STR[d.win]}`, 40, 250, WHITE, '点一下换胜利条件。', () => { d.win = d.win ? 0 : 1; draw(); }, 160);
      this.bottomBtns(w, sw, 384, 384 - 56, (b) => {
        this.close('pkdetail');
        this.onReply(sw, b, `${d.time}|${escapeStr(d.atk)}|${escapeStr(d.def)}|${d.ready}|${d.member}|${d.win}`);
      });
    };
    draw();
  }

  /** 族长让位：选人 WN 32（familyLeaderChangeWN，7×8 格石框）→ 确认（6×2 格）→ FM L|CHANGE|Q|格|名 */
  private showLeaderSelect(sw: ServerWindow) {
    const t = sw.text.split('|');   // L|CHANGE|L|人数|格|名|格|名…
    const n = +t[3] || 0;
    const people: { idx: number; name: string }[] = [];
    for (let i = 0; i < n; i++) people.push({ idx: +t[4 + i * 2], name: t[5 + i * 2] ?? '' });
    const w = this.open('lsel', 448, 384, 'c', 'stone');
    w.txt('请选择家族成员：', 30, 30);
    people.forEach((p, i) => w.link(p.name, 30 + Math.floor(i / 10) * 150, 60 + (i % 10) * 20, WHITE, `把族长让给 ${p.name}。`, () => {
      this.onSe(217);
      const q = this.open('lq', 384, 96, 'c', 'stone');
      q.txt(`你确定要将族长的位子交给${p.name}吗？`, 24, 24, WHITE, 340);
      q.tbtn('离开', 80, 60, () => this.close('lq'));
      q.tbtn('确定', 250, 60, () => { this.onFM(`L|CHANGE|Q|${p.idx}|${escapeStr(p.name)}`); this.close('lq'); this.close('lsel'); });
    }, 140));
    if (!people.length) w.txt('（没有能接任族长的成员：要在线、在同一个星球）', 30, 60, GRAY, 380);
    w.tbtn('离开', 300 - 27, 350, () => { this.onSe(203); this.close('lsel'); });
  }
  /** 别人要把族长让给我 WN 34（6×3 格石框）：愿意/不愿意 → FM L|CHANGE|A|1或0|族长名|编号 */
  private showLeaderAsk(sw: ServerWindow) {
    const [name, idx] = sw.text.split('|');
    const w = this.open('la', 384, 144, 'c', 'stone');
    w.txt(`${name} 希望将族长的位子交给你，你要接受吗？`, 24, 30, WHITE, 340);
    const ans = (v: number) => () => { this.onFM(`L|CHANGE|A|${v}|${escapeStr(name ?? '')}|${idx ?? ''}`); this.close('la'); };
    w.tbtn('不愿意', 80, 100, ans(0));
    w.tbtn('愿意', 250, 100, ans(1));
    this.escapeHooks.set('la', ans(0));
  }

  // ======================== 家族银行 ========================
  /** 个人帐户（menu.cpp BankmanInit / 19096 起）：底图 26240（270×160）在正中。上钮把存款挪到现金（取），下钮把现金挪到存款（存），
   *  按住不放越挪越快；确定发 B|G|原现金-现在现金（正数存、负数取）。人一走就关（原版 MenuToggleFlag） */
  private bank = { gold: 0, save: 0, gold0: 0 };
  private showBank(save: number) {
    const gold = this.s.player.gold ?? 0;
    this.bank = { gold, save, gold0: gold };
    this.renderBank();
  }
  private renderBank() {
    const w = this.open('bank', 272, 150, 'c', 26240);
    const b = this.bank;
    const trn = (this.s.player as { transmigration?: number }).transmigration ?? 0;
    const cash = w.txt('', 120, 38, WHITE, 100), dep = w.txt('', 120, 84, WHITE, 100);
    cash.style.textAlign = 'right'; dep.style.textAlign = 'right';
    const draw = () => { cash.textContent = String(b.gold); dep.textContent = String(b.save); };
    draw();
    // 上：存款 → 现金
    this.holdBtn(w, 26188, 26189, 140, 70, '取款', '从存款里取出来（按住越来越快）。', (n) => {
      const m = Math.min(n, b.save, maxGold(trn) - b.gold);
      if (m <= 0) return false;
      b.save -= m; b.gold += m; draw(); return true;
    });
    // 下：现金 → 存款
    this.holdBtn(w, 26190, 26191, 200, 70, '存款', '把现金存进去（按住越来越快）。', (n) => {
      if (!this.s.family.name) { showBottomLine('没有家族时只能领取存款。'); return false; }
      const m = Math.min(n, b.gold, MAX_BANKGOLD - b.save);
      if (m <= 0) return false;
      b.gold -= m; b.save += m; draw(); return true;
    });
    w.btn(26093, null, 75, 133, '确定', '照现在的数字存取。', () => {
      const d = b.gold0 - b.gold;
      if (d) this.onFM(`B|G|${d}`);
      this.onSe(203); this.close('bank');
    });
    w.btn(26050, null, 200, 133, '取消', '不存也不取。', () => { this.onSe(203); this.close('bank'); });
  }

  /** 家族共同帐户（login.cpp familyTaxWN）：5×4 格石框在正中。只有族长、长老能取 */
  private fmBank = { gold: 0, save: 0, gold0: 0 };
  private showFmBank(save: number) {
    const gold = this.s.player.gold ?? 0;
    this.fmBank = { gold, save, gold0: gold };
    const w = this.open('fmbank', 320, 192, 'c', 'stone');
    const b = this.fmBank;
    const lead = this.s.family.job === FM_JOB.LEADER || this.s.family.job === FM_JOB.ELDER;
    const trn = (this.s.player as { transmigration?: number }).transmigration ?? 0;
    w.txt(`${this.s.family.name}  家族的帐户`, 80, 30, WHITE, 220);
    w.txt('存  款：', 60, 70); w.txt('现  金：', 60, 120);
    const dep = w.txt('', 150, 70, WHITE, 100), cash = w.txt('', 150, 120, WHITE, 100);
    dep.style.textAlign = 'right'; cash.style.textAlign = 'right';
    const draw = () => { dep.textContent = String(b.save); cash.textContent = String(b.gold); };
    draw();
    this.holdBtn(w, 26188, 26189, 230, 105, '存入', '把现金存进家族帐户（按住越来越快）。', (n) => {
      const m = Math.min(n, b.gold, MAX_FMBANKGOLD - b.save);
      if (m <= 0) return false;
      b.gold -= m; b.save += m; draw(); return true;
    });
    if (lead) this.holdBtn(w, 26190, 26191, 190, 105, '取出', '从家族帐户取出来（族长、长老才能取）。', (n) => {
      const m = Math.min(n, b.save, maxGold(trn) - b.gold);
      if (m <= 0) return false;
      b.save -= m; b.gold += m; draw(); return true;
    });
    w.btn(26093, null, 100, 160, '确定', '照现在的数字存取。', () => {
      const d = b.gold0 - b.gold;
      if (d) this.onFM(`B|T|${d}`);
      this.onSe(203); this.close('fmbank');
    });
    w.btn(26050, null, 220, 160, '取消', '不存也不取。', () => { this.onSe(203); this.close('fmbank'); });
  }

  /** 游乐场银行（个人银行）WN 24（login.cpp BankProc）：底图 26287（270×160）在正中，服务端给的文字就是现在的存款。
   *  上钮取、下钮存，按住越来越快；OK 回按钮 4 和差额（正数存、负数取），取消回按钮 0。原版存的时候身上至少留 1 块 */
  private showGambleBank(sw: ServerWindow) {
    const save0 = Math.max(0, Math.min(MAX_PERSONAL_BANKGOLD, parseInt(sw.text, 10) || 0));
    const gold0 = this.s.player.gold ?? 0;
    const trn = (this.s.player as { transmigration?: number }).transmigration ?? 0;
    let d = 0;   // 原版 Gold：正数是要存进去的
    const w = this.open('gbank', 270, 160, 'c', 26287);
    const cash = w.txt('', 180, 42, WHITE, 48), dep = w.txt('', 180, 90, WHITE, 48);
    cash.style.textAlign = 'right'; dep.style.textAlign = 'right';
    const draw = () => { cash.textContent = String(gold0 - d); dep.textContent = String(save0 + d); };
    draw();
    this.holdBtn(w, 26188, 26189, 140, 74, '取款', '从存款里取出来（按住越来越快）。', (n) => {
      const m = Math.min(n, save0 + d, maxGold(trn) - (gold0 - d));
      if (m <= 0) return false;
      d -= m; draw(); return true;
    });
    this.holdBtn(w, 26190, 26191, 200, 74, '存款', '把现金存进去（按住越来越快）。', (n) => {
      const m = Math.min(n, MAX_PERSONAL_BANKGOLD - save0 - d, gold0 - d - 1);
      if (m <= 0) return false;
      d += m; draw(); return true;
    });
    w.btn(26093, null, 75, 140, '确定', '照现在的数字存取。', () => { this.close('gbank'); this.onReply(sw, BTN.YES, String(d)); });
    w.btn(26050, null, 200, 140, '取消', '不存也不取。', () => { this.close('gbank'); this.onReply(sw, 0, ''); });
    this.escapeHooks.set('gbank', () => this.close('gbank'));   // 原版按 ESC 只关窗，不回服务端
  }

  /** 按住连续加减的钮（原版：每 30 帧步长 ×5，单步最多 1 万） */
  private holdBtn(w: SaWin, up: number, down: number, ax: number, ay: number, label: string, tip: string, step: (n: number) => boolean) {
    let timer = 0, n = 1, frames = 0;
    const stop = () => { clearInterval(timer); timer = 0; };
    const b = w.btn(up, down, ax, ay, label, tip, () => {});
    b.onclick = (e) => e.stopPropagation();
    b.addEventListener('pointerdown', () => {
      n = 1; frames = 0;
      if (!step(n)) { this.onSe(220); return; }
      this.onSe(217);
      timer = window.setInterval(() => {
        if (++frames % 30 === 0) n = Math.min(10000, n * 5);
        if (!step(n)) stop();
      }, 1000 / 30);
    });
    b.addEventListener('pointerup', stop);
    b.addEventListener('pointerleave', stop);
  }

  /** 人走动时关银行窗（原版走一步就关） */
  onWalk() { for (const k of ['bank', 'fmbank', 'gbank']) if (this.wins.has(k)) this.close(k); }

  snapshot() { return { open: [...this.wins.keys()], family: this.s.family, list: this.list, detail: this.detail, members: this.members && { ...this.members, w: undefined }, bank: this.bank, fmBank: this.fmBank }; }
}

/** 图号要先确认有高清图（没有时窗口照样能用，只是底图空着） */
export const familyArt = () => [26239, 26240, 26042, 26093, 26096, 26050, 26241, 26243, 26180, 26182, 26184, 26186, 26188, 26190].filter((g) => !meta(g));
