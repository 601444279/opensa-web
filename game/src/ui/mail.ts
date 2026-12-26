// 名片和邮件窗（M6-9，底部「郵件」钮）：照原版 client/stoneage/system/menu.cpp 15688 起的 mailWndNo 几个子窗。
//   名片一览 MAIL_WND_VIEW（底图 26082）：一页 4 张名片、20 页，每张画脸、名字（点名字看往来记录）、Lv、转生、DP、在线/离线图、寫信钮、刪除钮。
//   选信的种类 MAIL_WND_SELECT（3×3 格石框）：身上有设成“邮件”的宠物时，先选普通邮件还是宠物邮件。
//   写信 MAIL_WND_SEND（26200）：右边收信人一页 4 个（点了变青色，可以多选），左边清除选择、翻页，下面信的内容（最多 140 字节）、清除、傳送、回上一頁。
//   宠物邮件 MAIL_WND_PET_SEND（26201）：右上宠物、左上带的道具（「道具」钮去选），收信人只能选一个，对方要在线。
//   选道具 MAIL_WND_ITEM（26061 + 26072「ITEM」）：双击能随宠物寄的道具（道具旗标第 0 位，原版 ITEM_FLAG_PET_MAIL）。
//   往来记录 MAIL_WND_HISTORY（26203）：跟某人的信，一页一封，20 页循环；看过的信去掉“没读”。
// 协议：见 net/session.ts（AB/ABI 名片表、AAB 交换、DAB 删除、MSG 写信/收信、PMSG 宠物邮件）。
// 收到的信照原版存在本机（原版存文件 MailHistory，这里用 localStorage，键按账号+角色分开），每个名片格最多 20 封；
// 名片被删掉（服务端发来这一格是空的）时，这一格的往来记录一起清掉（原版 lssproto_AB_recv / ABI_recv 就是这样）。
// 原版只记收到的信，不记自己寄出的，这里照做。
import type { AddressCard } from '../net/session.ts';
import { itemLabel } from './equipment_sets.ts';
import { ADDRESS_MAX } from '../net/session.ts';
import type { StatusStore } from '../net/status.ts';
import { EQUIP_SLOTS } from '../net/status.ts';
import { toGbk } from '../net/saproto.ts';
import { skey } from '../store.ts';
import { claimSlot, meta, showBottomLine } from './skin.ts';
import { kit, FONT_PAL } from './panels.ts';

/** 一封收到的信。pet：宠物邮件带来的宠物（图号、等级、名字）和道具图号（-1 没带） */
export interface MailMsg { date: string; text: string; unread: boolean; pet?: { gfx: number; level: number; name: string; item: number } }
interface MailBox { name: string; list: MailMsg[] }   // list 新的在前

const PER_PAGE = 4;                      // 原版 MAX_ADR_BOOK_COUNT
const PAGES = ADDRESS_MAX / PER_PAGE;    // 原版 MAX_ADR_BOOK_PAGE（20）
const MAX_HISTORY = 20;                  // 原版 MAIL_MAX_HISTORY
const MAIL_BYTES = 140;                  // 原版 MAIL_STR_LEN（GBK 字节）
const LINE_BYTES = 28;                   // 原版一行 28 字节（原版字大）；这边字小一号，往来记录按框宽一行 40 字节
const HIST_LINE = 40;
const TRN = ['', '壹', '贰', '参', '肆', '伍', '陆'];   // 原版 TransmigrationStr（_TRANS_6）
const GRAY = FONT_PAL[7], WHITE = FONT_PAL[0], AQUA = FONT_PAL[1], RED = FONT_PAL[6];

type Page = 'view' | 'select' | 'send' | 'pet' | 'item' | 'history';

const gbkLen = (s: string) => toGbk(s).length;
/** 按 GBK 字节数截断（中文 2 字节） */
function cutGbk(s: string, max: number): string {
  let out = '', n = 0;
  for (const ch of s) { const b = ch.charCodeAt(0) < 0x80 ? 1 : 2; if (n + b > max) break; out += ch; n += b; }
  return out;
}
/** 按 28 字节一行折开（原版历史窗就是这样切，半个汉字挪到下一行） */
function wrapGbk(s: string, w = LINE_BYTES): string[] {
  const lines: string[] = [];
  for (const para of s.split('\n')) {
    let cur = '', n = 0;
    for (const ch of para) {
      const b = ch.charCodeAt(0) < 0x80 ? 1 : 2;
      if (n + b > w) { lines.push(cur); cur = ''; n = 0; }
      cur += ch; n += b;
    }
    lines.push(cur);
  }
  return lines;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export class MailWindow {
  readonly box: HTMLDivElement;
  private status: StatusStore;
  /** 名片表（服务端 AB/ABI 来的），80 格 */
  cards: (AddressCard | null)[] = Array(ADDRESS_MAX).fill(null);
  private hist: Record<number, MailBox> = {};
  private storeKey = '';
  private page: Page = 'view';
  private backPage: Page = 'view';   // 写信窗按「回上一頁」回哪（原版 mailWndNoBak）
  private viewPage = 0;              // 名片一览第几页
  private sendPage = 0;              // 写信窗收信人第几页
  private sendTo = new Set<number>();
  private draft = '';
  private histSel = 0;               // 往来记录看的是哪个名片格
  private histPage = 0;              // 第几封（0 = 最新）
  private delAsk: number | null = null;   // 问“可以嗎？”的那张名片
  private mailItem = -1;             // 宠物邮件带的道具格
  private itemPage = 0;
  private lastSend = 0;

  onOpenChange: (open: boolean) => void = () => {};
  onSendMail: (index: number, text: string) => void = () => {};
  onPetMail: (index: number, pet: number, item: number, text: string) => void = () => {};
  onDelete: (index: number) => void = () => {};
  /** 有没有没读的信（左上的信灯、底部「郵件」钮闪） */
  onLamp: (on: boolean) => void = () => {};
  /** 聊天栏写一行（收到信时原版写“收到X送来的邮件！”） */
  onChat: (text: string) => void = () => {};
  /** 放原版音效（202 开窗、203 关窗、217 翻页/选、220 不行、101 寄信/收信） */
  onSe: (no: number) => void = () => {};
  /** 在战斗里（原版战斗中只能写普通信） */
  inBattle: () => boolean = () => false;

  constructor(host: HTMLElement, status: StatusStore) {
    this.status = status;
    this.box = el('div', 'panel sk-win sk-left');
    this.box.id = 'mailWin';
    this.box.hidden = true;
    host.appendChild(this.box);
  }

  // ---------- 数据 ----------
  /** 进游戏时调：往来记录按账号+角色存 */
  setOwner(user: string, char: string) {
    this.storeKey = skey(`mail.${user}.${char}`);
    try { this.hist = JSON.parse(localStorage.getItem(this.storeKey) ?? '{}') ?? {}; } catch { this.hist = {}; }
    this.lamp();
  }
  private save() { if (this.storeKey) try { localStorage.setItem(this.storeKey, JSON.stringify(this.hist)); } catch { /* 存不下就算了 */ } }
  private lamp() { this.onLamp(Object.values(this.hist).some((b) => b.list.some((m) => m.unread))); }
  /** 名片格变了：空了，或者换了个人，这一格的往来记录清掉 */
  private syncCard(i: number, c: AddressCard | null) {
    const h = this.hist[i];
    if (h && (!c || (h.name && h.name !== c.name))) { delete this.hist[i]; this.save(); }
    else if (h && c && !h.name) { h.name = c.name; this.save(); }
    this.cards[i] = c;
  }
  setBook(cards: (AddressCard | null)[]) {
    cards.forEach((c, i) => this.syncCard(i, c));
    this.lamp();
    if (this.isOpen) this.render();
  }
  setCard(i: number, c: AddressCard | null) {
    if (i < 0 || i >= ADDRESS_MAX) return;
    this.syncCard(i, c);
    this.lamp();
    if (this.isOpen) this.render();
  }
  /** 收到信（MSG）：普通信 [日期, 内容, -1]，宠物邮件 [日期, 内容, 宠物图号, 等级, 名字, 道具图号] */
  receive(i: number, f: string[]) {
    const c = this.cards[i];
    const flag = parseInt(f[2] ?? '-1', 10);
    const msg: MailMsg = { date: (f[0] ?? '').trim(), text: f[1] ?? '', unread: true };
    if (flag !== -1 && !Number.isNaN(flag)) msg.pet = { gfx: flag, level: +f[3] || 0, name: f[4] ?? '', item: parseInt(f[5] ?? '-1', 10) };
    const box = this.hist[i] ?? (this.hist[i] = { name: c?.name ?? '', list: [] });
    box.list.unshift(msg);
    box.list.length = Math.min(box.list.length, MAX_HISTORY);
    // 正在看这个人的记录：页数往后挪一页，看的还是同一封（原版 mailHistoryWndPageNo++）
    if (this.isOpen && this.page === 'history' && this.histSel === i) this.histPage = Math.min(this.histPage + 1, MAX_HISTORY - 1);
    this.save();
    this.onChat(msg.pet ? `收到${c?.name ?? ''}送来的宠物邮件！` : `收到${c?.name ?? ''}送来的邮件！`);
    this.onSe(101);
    this.lamp();
    if (this.isOpen) this.render();
  }
  history(i: number): MailMsg[] { return this.hist[i]?.list ?? []; }
  private unread(i: number) { return this.history(i).some((m) => m.unread); }

  // ---------- 开关 ----------
  get isOpen() { return !this.box.hidden; }
  open() {
    claimSlot('left', this.box, () => this.close());
    this.box.hidden = false;
    this.page = 'view'; this.delAsk = null;
    // 有没读的信就翻到那一页（原版开窗时找第一张有没读信的名片）
    const first = this.cards.findIndex((c, i) => c && this.unread(i));
    if (first >= 0) this.viewPage = Math.floor(first / PER_PAGE);
    this.render();
    this.onOpenChange(true);
  }
  close() {
    if (this.box.hidden) return;
    this.box.hidden = true;
    showBottomLine('');
    this.onOpenChange(false);
  }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  private go(p: Page) { this.page = p; this.delAsk = null; this.render(); }
  /** 名片上的「寫信」/往来记录里的「寫信」：只选这一个人，身上有邮件宠物先问信的种类 */
  private startMail(i: number) {
    this.backPage = this.page;
    this.sendTo = new Set([i]);
    this.sendPage = this.viewPage;
    this.onSe(202);
    this.go(!this.inBattle() && this.mailPet() >= 0 ? 'select' : 'send');
  }
  private openHistory(i: number) {
    this.histSel = i;
    // 打开时看最早那封没读的（原版从第 20 页往前找），都读过就看最新的
    const list = this.history(i);
    let p = 0;
    for (let j = list.length - 1; j > 0; j--) if (list[j].unread) { p = j; break; }
    this.histPage = p;
    this.onSe(202);
    this.go('history');
  }
  /** 设成“邮件”状态的宠物（宠物窗左边的状态钮，状态 4），没有是 -1 */
  private mailPet(): number {
    const i = this.status.petState.findIndex((s, n) => s === 4 && !!this.status.pets[n]);
    return i;
  }
  private trySend() {
    const now = performance.now();
    if (now - this.lastSend < 5000) { this.onSe(220); showBottomLine('寄得太快了，等几秒再寄。'); return; }   // 原版 ItemUseTime：5 秒一封
    const to = [...this.sendTo].filter((i) => this.cards[i]);
    if (!this.draft.trim() || !to.length) { this.onSe(220); showBottomLine(!to.length ? '先在右边点选收信人。' : '信还是空的。'); return; }
    this.lastSend = now;
    for (const i of to) this.onSendMail(i, this.draft);
    this.onSe(101);
  }
  private tryPetSend() {
    const pet = this.mailPet();
    const to = [...this.sendTo].filter((i) => this.cards[i]);
    if (!this.draft.trim() || to.length !== 1 || pet < 0) { this.onSe(220); showBottomLine(pet < 0 ? '没有设成“邮件”的宠物。' : !to.length ? '先在右边点选收信人。' : '信还是空的。'); return; }
    const i = to[0];
    if (!this.cards[i]!.online) { this.onChat('该玩家不在线上！'); this.onSe(220); return; }
    this.onPetMail(i, pet, this.mailItem, this.draft);
    this.mailItem = -1;
    this.onSe(101);
  }
  /** 收信人点一下：写信可多选；宠物邮件只能一个 */
  private pick(i: number, single: boolean) {
    if (!this.cards[i]) return;
    if (this.sendTo.has(i)) this.sendTo.delete(i);
    else if (single && this.sendTo.size) { this.onSe(220); return; }
    else this.sendTo.add(i);
    this.onSe(217);
    this.render();
  }

  // ---------- 画 ----------
  render() {
    if (!this.isOpen) return;
    const skin = document.documentElement.classList.contains('skin') && !!meta(26082);
    const b = this.box;
    b.dataset.page = this.page;
    b.replaceChildren();
    if (skin) {
      b.classList.toggle('sk-full', this.page !== 'select');
      if (this.page === 'view') this.skView();
      else if (this.page === 'select') this.skSelect();
      else if (this.page === 'send') this.skSend();
      else if (this.page === 'pet') this.skPet();
      else if (this.page === 'item') this.skItem();
      else this.skHistory();
    } else {
      b.classList.remove('sk-full');
      this.plain();
    }
  }

  /** 一段可以点的字（名字） */
  private link(t: HTMLElement, tip: string, fn: () => void) {
    t.classList.add('link');
    t.onclick = (e) => { e.stopPropagation(); fn(); };
    t.onpointerenter = () => showBottomLine(tip);
    t.onpointerleave = () => showBottomLine('');
    return t;
  }
  private textarea(k: ReturnType<typeof kit>, x: number, y: number, w: number, h: number) {
    const ta = k.pos(document.createElement('textarea'), x, y, w, h);
    ta.className = 'mail-text';
    ta.value = this.draft;
    ta.spellcheck = false;
    ta.placeholder = '在这里写信（最多 70 个字）';
    ta.oninput = () => { const v = cutGbk(ta.value, MAIL_BYTES); if (v !== ta.value) ta.value = v; this.draft = v; };
    ta.onkeydown = (e) => e.stopPropagation();   // 打字不要触发游戏快捷键
    ta.onkeyup = (e) => e.stopPropagation();
    this.box.append(ta);
    return ta;
  }
  /** 收信人一页 4 个（写信窗、宠物邮件窗共用）：离线灰、在线白、选上青 */
  private recipients(k: ReturnType<typeof kit>, x: number, y0: number, single: boolean) {
    const base = this.sendPage * PER_PAGE;
    for (let j = 0; j < PER_PAGE; j++) {
      const i = base + j, c = this.cards[i];
      if (!c) continue;
      const color = this.sendTo.has(i) ? AQUA : c.online ? WHITE : GRAY;
      this.link(k.txt(c.name, x, y0 + j * 23, 144, 'center', color), `${c.name}（${c.online ? '在线' : '不在线'}）：点一下选为收信人，再点取消`, () => this.pick(i, single));
    }
  }
  private flip(cur: number, d: number) { this.onSe(217); return (cur + d + PAGES) % PAGES; }

  /** 名片一览（26082，272×440，每张名片高 96） */
  private skView() {
    const k = kit(this.box);
    const base = this.viewPage * PER_PAGE;
    for (let j = 0; j < PER_PAGE; j++) {
      const i = base + j, c = this.cards[i], y = j * 96;
      if (!c) continue;
      if (c.face) k.sprite(c.face, 44, 68 + y);
      if (this.unread(i)) {   // 原版在名片左边飞一封信（SPR_mail），这里在脸框上角放一封会跳的信
        const s = k.sprite(100507, 30, 46 + y); s.classList.add('mail-letter');
      }
      this.link(k.txt(c.name, 80, 30 + y, 128, 'center', WHITE), `看跟 ${c.name} 的往来信件。`, () => this.openHistory(i));
      k.txt(c.level, 104, 60 + y, 24, 'right', WHITE);
      if (TRN[c.trn]) k.txt(TRN[c.trn], 152, 59 + y, 24, 'left', AQUA);
      k.txt(c.dp, 103, 88 + y, 64, 'right', WHITE);
      k.pic(c.online ? 26084 : 26085, 193, 53 + y);
      k.btn(26086, null, 193, 70 + y, '写信', `写信给 ${c.name}。`, () => this.startMail(i));
      k.btn(26087, null, 193, 93 + y, '删除', `删掉 ${c.name} 的名片（往来记录一起删）。`, () => { if (this.delAsk == null) { this.onSe(202); this.delAsk = i; this.render(); } });
    }
    k.btn(26180, 26181, 29, 413, '上一页', '上一页名片。', () => { if (this.delAsk != null) return; this.viewPage = this.flip(this.viewPage, -1); this.render(); });
    k.txt(this.viewPage + 1, 62, 413, 16, 'right', WHITE);
    k.btn(26182, 26183, 87, 413, '下一页', '下一页名片。', () => { if (this.delAsk != null) return; this.viewPage = this.flip(this.viewPage, 1); this.render(); });
    k.btn(26042, null, 152, 413, '关闭', '关闭名片窗。', () => { this.onSe(203); this.close(); });
    if (!this.cards.some((c) => c)) k.txt('还没有名片：面朝别的玩家按左上「名片」钮交换', 14, 180, 244, 'center', GRAY).classList.add('memo');
    // 删除确认：原版在这张名片上开一个“可以嗎？”小窗（26090 + 是/否）
    if (this.delAsk != null && this.delAsk >= base && this.delAsk < base + PER_PAGE) {
      const y = (this.delAsk - base) * 96, i = this.delAsk;
      const ask = [k.pic(26090, 42, 50 + y),
        k.btn(26091, null, 58, 79 + y, '是', '删掉这张名片。', () => { this.delAsk = null; this.onDelete(i); this.onSe(217); this.render(); }),
        k.btn(26092, null, 138, 79 + y, '否', '不删。', () => { this.delAsk = null; this.onSe(203); this.render(); })];
      for (const e of ask) e.classList.add('mail-ask');   // 盖在名片的钮上面（原版 DISP_PRIO_YES_NO_WND）
    } else this.delAsk = null;
  }

  /** 普通邮件 / 宠物邮件（3×3 格石框，(40,40)） */
  private skSelect() {
    const inner = el('div', 'mail-abs'); this.box.append(inner);
    const k = kit(inner);
    const hasPet = this.mailPet() >= 0;
    this.link(k.txt('  普 通 邮 件   ', 28, 32, 136, 'left', WHITE), '写一封普通的信。', () => { this.onSe(202); this.go('send'); });
    this.link(k.txt('  宠 物 邮 件   ', 28, 64, 136, 'left', hasPet ? WHITE : RED), '让设成“邮件”的宠物把信（和道具）送过去，对方要在线。', () => {
      if (!hasPet) { this.onSe(220); return; }
      this.sendTo = new Set([...this.sendTo].slice(0, 1));
      this.mailItem = -1;
      this.onSe(202); this.go('pet');
    });
    k.btn(26043, null, 56, 104, '回上一页', '回名片一览。', () => { this.onSe(203); this.go('view'); });
  }

  /** 写信（26200，272×304） */
  private skSend() {
    const k = kit(this.box);
    this.recipients(k, 111, 41, false);
    k.btn(26172, 26173, 11, 67, '清除收信人', '收信人全部不选。', () => { this.sendTo.clear(); this.onSe(217); this.render(); });
    k.btn(26180, 26181, 6, 101, '上一页', '上一页收信人。', () => { this.sendPage = this.flip(this.sendPage, -1); this.render(); });
    k.txt(this.sendPage + 1, 39, 101, 16, 'right', WHITE);
    k.btn(26182, 26183, 64, 101, '下一页', '下一页收信人。', () => { this.sendPage = this.flip(this.sendPage, 1); this.render(); });
    const ta = this.textarea(k, 12, 144, 248, 100);
    k.btn(26172, 26173, 156, 246, '清除内容', '把信的内容清掉。', () => { this.draft = ''; ta.value = ''; this.onSe(217); ta.focus(); });
    k.btn(26099, 26174, 36, 277, '传送', '把信寄给选上的人（5 秒一封）。', () => this.trySend());
    k.btn(26043, null, 156, 277, '回上一页', '不写了，回去。', () => { this.onSe(203); this.go(this.backPage === 'history' ? 'history' : 'view'); });
    setTimeout(() => ta.focus(), 0);
  }

  /** 宠物邮件（26201，272×440） */
  private skPet() {
    const k = kit(this.box);
    const no = this.mailPet(), p = no >= 0 ? this.status.pets[no] : null;
    if (!p) { this.go('view'); return; }
    k.sprite(p.gfx, 190, 120);
    k.txt(p.freeName || p.name, 120, 14, 144, 'center', WHITE);
    const it = this.mailItem >= 0 ? this.status.items[this.mailItem] : null;
    if (it) { k.sprite(it.gfx, 56, 96); const h = k.pos(el('div', 'sk-hit'), 32, 72, 48, 48); h.title = itemLabel(it.name); this.box.append(h); }
    else this.mailItem = -1;
    this.recipients(k, 111, 177, true);
    k.btn(26202, null, 18, 120, '道具', '选一件让宠物带过去的道具。', () => { this.onSe(202); this.go('item'); });
    k.btn(26180, 26181, 5, 233, '上一页', '上一页收信人。', () => { this.sendPage = this.flip(this.sendPage, -1); this.render(); });
    k.txt(this.sendPage + 1, 38, 233, 16, 'right', WHITE);
    k.btn(26182, 26183, 63, 233, '下一页', '下一页收信人。', () => { this.sendPage = this.flip(this.sendPage, 1); this.render(); });
    const ta = this.textarea(k, 12, 280, 248, 100);
    k.btn(26172, 26173, 156, 382, '清除内容', '把信的内容清掉。', () => { this.draft = ''; ta.value = ''; this.onSe(217); ta.focus(); });
    k.btn(26099, 26174, 36, 413, '传送', '让宠物把信送过去。', () => this.tryPetSend());
    k.btn(26043, null, 156, 413, '回上一页', '不寄了，回名片一览。', () => { this.onSe(203); this.go('view'); });
  }

  /** 宠物邮件选道具（26061 + 26072，格子照战斗道具窗：中心 x 32+51 列、y 41+48 行） */
  private skItem() {
    const k = kit(this.box);
    k.pic(26072, 0, -21);
    const items = this.status.items;
    const pages = Math.max(1, Math.min(3, Math.ceil(Math.max(items.length - EQUIP_SLOTS, 15) / 15)));
    if (this.itemPage >= pages) this.itemPage = 0;
    const info = el('div', 'mail-info'); this.box.append(info);
    const show = (it: (typeof items)[number] | null) => {
      info.replaceChildren();
      if (!it) return;
      const ik = kit(info);
      ik.txt(itemLabel(it.name), 16, 173, 240, 'left', FONT_PAL[it.color] ?? WHITE);
      wrapGbk(it.memo ?? '').slice(0, 3).forEach((ln, n) => ik.txt(ln, 16, 199 + n * 24, 240, 'left'));
      if (!(it.flags & 1)) ik.txt('（这件不能随宠物寄送）', 16, 199 + 72 - 24, 240, 'left', RED);
    };
    for (let n = 0; n < 15; n++) {
      const slot = EQUIP_SLOTS + this.itemPage * 15 + n, it = items[slot];
      if (!it) continue;
      const cx = 32 + (n % 5) * 51, cy = 41 + Math.floor(n / 5) * 48;
      const s = k.sprite(it.gfx, cx, cy);
      if (!(it.flags & 1)) s.classList.add('mail-dim');
      const c = k.pos(el('div', 'sk-cell'), cx - 24, cy - 24, 49, 47);
      c.dataset.slot = String(slot); c.title = itemLabel(it.name);
      if (it.pile > 1) c.append(k.pos(el('span', 'sv pile', String(it.pile)), 34, 18, 20));
      c.onpointerenter = () => show(it);
      c.onpointerleave = () => show(null);
      c.ondblclick = () => {
        if (!(it.flags & 1)) { this.onSe(220); showBottomLine('这件道具不能随宠物寄送。'); return; }
        this.mailItem = slot; this.onSe(203); this.go('pet');
      };
      this.box.append(c);
    }
    if (pages > 1) for (let i = 0; i < pages; i++) {
      const t = k.pos(el('button', 'sk-page sk-page-r noskin' + (i === this.itemPage ? ' on' : ''), String(i + 1)), 272, 10 + i * 50, 18, 44);
      t.onclick = () => { this.itemPage = i; this.render(); };
      this.box.append(t);
    }
    k.btn(26042, null, 96, 255, '关闭', '不选道具，回宠物邮件。', () => { this.onSe(203); this.go('pet'); });
  }

  /** 往来记录（26203，272×424）：一页一封 */
  private skHistory() {
    const k = kit(this.box);
    const i = this.histSel, c = this.cards[i];
    const list = this.history(i), m = list[this.histPage];
    k.txt(c?.name ?? this.hist[i]?.name ?? '', 64, 34, 144, 'center', WHITE);
    if (m) {
      if (m.unread) { m.unread = false; this.save(); this.lamp(); }
      k.sprite(100507, 28, 244);   // 原版 pActLetter[0]：(28,244) 一封信
      k.txt(m.date, 148, 236, 110, 'left', WHITE);
      wrapGbk(m.text, HIST_LINE).slice(0, 6).forEach((ln, n) => k.txt(ln, 12, 260 + n * 20, 250, 'left', WHITE));
      if (m.pet) {   // 宠物邮件：上面的框里画送信来的宠物和它带的道具（原版是宠物走进来，指着能看名字和等级）
        k.sprite(m.pet.gfx, 170, 170);
        if (m.pet.item >= 0) k.sprite(m.pet.item, 60, 128);
        k.txt(`${m.pet.name}　Lv${m.pet.level}`, 20, 60, 230, 'left', AQUA);
      }
    } else k.txt(list.length ? '' : '还没有收到过他的信', 12, 260, 250, 'left', GRAY);
    k.btn(26180, 26181, 33, 397, '上一封', '上一封信。', () => { this.histPage = (this.histPage + MAX_HISTORY - 1) % MAX_HISTORY; this.onSe(217); this.render(); });
    k.txt(this.histPage + 1, 67, 397, 16, 'right', WHITE);
    k.btn(26182, 26183, 92, 397, '下一封', '下一封信。', () => { this.histPage = (this.histPage + 1) % MAX_HISTORY; this.onSe(217); this.render(); });
    if (c) k.btn(26086, null, 164, 361, '写信', `回信给 ${c.name}。`, () => this.startMail(i));
    k.btn(26043, null, 156, 397, '回上一页', '回名片一览。', () => { this.onSe(203); this.go('view'); });
  }

  /** 没皮肤时的简易版：同样几个子窗，用普通按钮和列表 */
  private plain() {
    const b = this.box;
    const btn = (t: string, fn: () => void, dis = false) => { const x = el('button', '', t); x.type = 'button'; x.disabled = dis; x.onclick = fn; return x; };
    const row = (...e: (HTMLElement | string)[]) => { const d = el('div', 'sk-row'); d.append(...e); return d; };
    const foot = el('div', 'sk-foot');
    const title = { view: '名片', select: '邮件', send: '写信', pet: '宠物邮件', item: '选道具', history: '往来记录' }[this.page];
    b.append(el('div', 'title', title));
    const body = el('div', 'sk-body'); b.append(body, foot);
    const pager = (cur: number, n: number, set: (v: number) => void) => row(btn('◀', () => { set((cur + n - 1) % n); this.render(); }), ` ${cur + 1}/${n} `, btn('▶', () => { set((cur + 1) % n); this.render(); }));
    if (this.page === 'view') {
      const base = this.viewPage * PER_PAGE;
      if (!this.cards.some((c) => c)) body.append(el('p', 'sk-note', '还没有名片：面朝别的玩家按左上“名片”钮（或点那个玩家选“名片”）交换。'));
      for (let j = 0; j < PER_PAGE; j++) {
        const i = base + j, c = this.cards[i];
        if (!c) continue;
        const nm = btn(`${this.unread(i) ? '✉ ' : ''}${c.name}`, () => this.openHistory(i));
        body.append(row(nm, ` Lv${c.level}${TRN[c.trn] ? ' ' + TRN[c.trn] + '转' : ''} DP${c.dp} ${c.online ? '在线' : '离线'} `,
          btn('写信', () => this.startMail(i)),
          this.delAsk === i ? btn('确定删除', () => { this.delAsk = null; this.onDelete(i); this.render(); }) : btn('删除', () => { this.delAsk = i; this.render(); })));
      }
      body.append(pager(this.viewPage, PAGES, (v) => { this.viewPage = v; }));
      foot.append(btn('关闭', () => this.close()));
    } else if (this.page === 'select') {
      body.append(row(btn('普通邮件', () => this.go('send'))), row(btn('宠物邮件', () => { this.sendTo = new Set([...this.sendTo].slice(0, 1)); this.mailItem = -1; this.go('pet'); }, this.mailPet() < 0)));
      foot.append(btn('回上一页', () => this.go('view')));
    } else if (this.page === 'send' || this.page === 'pet') {
      const pet = this.page === 'pet';
      const base = this.sendPage * PER_PAGE;
      if (pet) {
        const p = this.status.pets[this.mailPet()];
        const it = this.mailItem >= 0 ? this.status.items[this.mailItem] : null;
        body.append(row(`送信的宠物：${p ? p.freeName || p.name : '（没有）'}　带的道具：${it ? it.name : '（不带）'} `, btn('选道具', () => this.go('item'))));
      }
      body.append(el('div', 'sk-note', pet ? '收信人（只能选一个，要在线）：' : '收信人（可以多选）：'));
      for (let j = 0; j < PER_PAGE; j++) {
        const i = base + j, c = this.cards[i];
        if (!c) continue;
        const x = btn(`${this.sendTo.has(i) ? '☑' : '☐'} ${c.name}${c.online ? '' : '（离线）'}`, () => this.pick(i, pet));
        body.append(row(x));
      }
      body.append(pager(this.sendPage, PAGES, (v) => { this.sendPage = v; }));
      const ta = el('textarea', 'mail-text-plain'); ta.rows = 4; ta.value = this.draft; ta.placeholder = '在这里写信（最多 70 个字）';
      ta.oninput = () => { const v = cutGbk(ta.value, MAIL_BYTES); if (v !== ta.value) ta.value = v; this.draft = v; };
      ta.onkeydown = (e) => e.stopPropagation();
      body.append(ta, el('div', 'sk-note', `${gbkLen(this.draft)}/${MAIL_BYTES} 字节`));
      foot.append(btn('传送', () => (pet ? this.tryPetSend() : this.trySend())), btn('清除', () => { this.draft = ''; this.render(); }), btn('回上一页', () => this.go(pet ? 'view' : this.backPage === 'history' ? 'history' : 'view')));
    } else if (this.page === 'item') {
      this.status.items.forEach((it, slot) => {
        if (!it || slot < EQUIP_SLOTS) return;
        body.append(row(btn(it.name, () => { this.mailItem = slot; this.go('pet'); }, !(it.flags & 1)), it.flags & 1 ? '' : ' 不能寄'));
      });
      foot.append(btn('不带道具', () => { this.mailItem = -1; this.go('pet'); }));
    } else {
      const i = this.histSel, list = this.history(i), m = list[this.histPage];
      body.append(el('div', 'sk-row', `跟 ${this.cards[i]?.name ?? this.hist[i]?.name ?? ''} 的信`));
      if (m) {
        if (m.unread) { m.unread = false; this.save(); this.lamp(); }
        body.append(el('div', 'sk-note', m.date));
        if (m.pet) body.append(el('div', 'sk-row', `送信的宠物：${m.pet.name} Lv${m.pet.level}${m.pet.item >= 0 ? '（带了道具）' : ''}`));
        body.append(el('p', 'mail-body-plain', m.text));
      } else body.append(el('p', 'sk-note', list.length ? '（这一页没有信）' : '还没有收到过他的信'));
      body.append(pager(this.histPage, MAX_HISTORY, (v) => { this.histPage = v; }));
      if (this.cards[i]) foot.append(btn('写信', () => this.startMail(i)));
      foot.append(btn('回上一页', () => this.go('view')));
    }
  }

  snapshot() { return { open: this.isOpen, page: this.page, cards: this.cards.map((c, i) => c && { i, ...c }).filter(Boolean), hist: this.hist, sendTo: [...this.sendTo] }; }
}
