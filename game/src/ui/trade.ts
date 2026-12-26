// 交易窗口：开着方向 D 皮肤时照原版 menu.cpp（_TRADESYSTEM2）的交易窗 26328 摆（renderSkin），没皮肤时是简易版。协议照服务端 char/trade.c（本服没开 _ITEM_PILEFORTRADE，走老格式）：
//   发起：面朝挨着的玩家发 "D|D"；对方开着“允许交易”、两人都没组队没在战斗，双方都会收到 "C|对方编号|对方名字|1"，开窗。
//   放东西（确认前）：道具 "T|对方编号|对方名字|I|1|道具格"，石币 "T|…|G|1|数量"，宠物 "T|…|P|3|宠物格"。
//     服务端转给对方："T|我的编号|我的名字|I|1|图号|名字|名字2|说明|道具格|耐久"、"…|G|1|数量"、"…|P|3|图号|名字|等级|攻|防|敏|宠物格|转生|最大血|技能格数|技能1~7"（技能是补丁 0042 加的）
//   确认（锁定，之后不能再放）："T|对方编号|对方名字|C|confirm"，对方收到 "T|…|C"。
//   双方都确认后按“成交”：各发一次清单 "T|对方编号|对方名字|K|我的 3 项|对方的 3 项"，每项是 种类|值，
//     前两项是道具(I 道具格)或石币(G 数量)，第三项是宠物(P 宠物格)，空的写 -1。服务端拿两边的清单对一遍，一致才交换（TRADE_CheckItembuf）。
//   关窗/取消："W|对方编号|对方名字"；成交或失败后服务端也会发 W 关窗，结果在聊天栏。
// 每边最多 2 件（道具或石币）+ 1 只宠物，这是这份服务端老格式的上限。
import type { StatusStore } from '../net/status.ts';
import { EQUIP_SLOTS } from '../net/status.ts';
import { itemLabel } from './equipment_sets.ts';
import { meta, showBottomLine } from './skin.ts';
import { kit, FONT_PAL } from './panels.ts';

/** 对方放上来的宠物（T|…|P|3|图号|名字|等级|攻|防|敏|宠物格|转生|最大血|技能格数|技能1~7；技能是补丁 0042 加的），「檢視」窗里看 */
interface OppPet { gfx: number; name: string; level: number; atk: number; def: number; quick: number; trn: number; maxHp: number; slot: number; skills: string[] }
// 原版交易窗（menu.cpp _TRADESYSTEM2）底图 26328 里的坐标：右下 5×3 道具格中心
const GRID_X0 = 347, GRID_Y0 = 271, GRID_DX = 51, GRID_DY = 49, BAG_PAGE = 15;

interface Offer { kind: 'I' | 'G' | 'P'; value: number; label: string; name?: string; extra?: string; right?: string; gfx?: number; memo?: string }

export class TradeUI {
  private root: HTMLDivElement;
  private status: StatusStore;
  /** 发一条交易消息 */
  onSend: (msg: string) => void = () => {};
  onOpenChange: (open: boolean) => void = () => {};
  private opp = { fd: '', name: '' };
  private mine: Offer[] = [];
  private theirs: Offer[] = [];
  private myConfirm = false;
  private theirConfirm = false;
  private sentK = false;
  isOpen = false;
  private oppPet: OppPet | null = null;
  private viewOpp = false;      // 「檢視」：换成原版检视窗 26329 看对方放的东西
  private viewSel: { pet: boolean; item: number } = { pet: true, item: -1 };   // 检视窗左边看哪样（原版 locknum / locknum2）
  private petIdx = -1;          // 宠物资料框正在看自己的哪只（原版 tradePetIndex，骑着的跳过）
  private dropGold = 0;         // 准备放的石币（原版 tradeWndDropGold）
  private page = 0;             // 道具格第几页

  constructor(host: HTMLElement, status: StatusStore) {
    this.status = status;
    this.root = document.createElement('div');
    this.root.id = 'trade';
    this.root.className = 'panel';
    this.root.hidden = true;
    host.append(this.root);
  }

  /** 服务端的交易消息（已拆段） */
  handle(f: string[]) {
    const kind = f[0];
    if (kind === 'C' && f[3] === '1') {
      this.opp = { fd: f[1], name: f[2] };
      this.mine = []; this.theirs = []; this.myConfirm = this.theirConfirm = this.sentK = false;
      this.oppPet = null; this.viewOpp = false; this.dropGold = 0; this.page = 0; this.noteText = '';
      this.petIdx = this.firstPet(0, 1);
      this.setOpen(true);
    } else if (kind === 'W') {
      this.setOpen(false);
    } else if (kind === 'T' && this.isOpen) {
      const what = f[3];
      if (what === 'I') this.addTheirs({ kind: 'I', value: Number(f[9]), label: `${f[6]}`, name: f[6], right: f[10] ?? '', gfx: Number(f[5]), memo: f[8] ?? '', extra: f[7] && f[7] !== f[6] ? f[7] : '' });
      else if (what === 'G') this.addTheirs({ kind: 'G', value: Number(f[5]), label: `石币 ${f[5]}` });
      else if (what === 'P') {
        this.theirs = [...this.theirs.filter((o) => o.kind !== 'P'), { kind: 'P', value: Number(f[11]), label: `宠物 ${f[6]} Lv${f[7]}`, name: f[6], right: `Lv:${f[7]}` }];
        this.oppPet = { gfx: Number(f[5]), name: f[6], level: Number(f[7]), atk: Number(f[8]), def: Number(f[9]), quick: Number(f[10]), trn: Number(f[12] ?? 0), maxHp: Number(f[13] ?? 0),
          slot: Number(f[14] ?? 0), skills: f.slice(15, 22) };
      }
      else if (what === 'C') this.theirConfirm = true;
      else if (what === 'A') this.theirConfirm = true;
      this.render();
    }
  }
  private addTheirs(o: Offer) {
    if (o.kind === 'G') { const i = this.theirs.findIndex((x) => x.kind === 'G'); if (i >= 0) { this.theirs[i] = o; return; } }
    this.theirs.push(o);
  }

  private setOpen(open: boolean) {
    this.isOpen = open; this.root.hidden = !open;
    this.onOpenChange(open);
    if (open) this.render();
  }

  private send(body: string) { this.onSend(`${body.replace('@', `${this.opp.fd}|${this.opp.name}`)}`); }

  /** 我放的东西：前两项（道具/石币）+ 宠物 */
  private list3(offers: Offer[]): string {
    const ig = offers.filter((o) => o.kind !== 'P');
    const pet = offers.find((o) => o.kind === 'P');
    const slot = (o?: Offer) => (o ? `${o.kind}|${o.value}` : 'I|-1');
    return `${slot(ig[0])}|${slot(ig[1])}|P|${pet ? pet.value : -1}`;
  }

  private putItem(slot: number) {
    const it = this.status.items[slot];
    if (!it || this.myConfirm) return;
    if (this.mine.filter((o) => o.kind !== 'P').length >= 2) return this.note('道具和石币一共只能放 2 样');
    if (this.mine.some((o) => o.kind === 'I' && o.value === slot)) return;
    this.mine.push({ kind: 'I', value: slot, label: itemLabel(it.name), name: itemLabel(it.name), right: it.durability });
    this.send(`T|@|I|1|${slot}`);
    this.render();
  }
  private putGold(n: number) {
    if (this.myConfirm || !(n > 0)) return;
    if (n > (this.status.player.gold ?? 0)) return this.note('石币不够');
    const i = this.mine.findIndex((o) => o.kind === 'G');
    if (i < 0 && this.mine.filter((o) => o.kind !== 'P').length >= 2) return this.note('道具和石币一共只能放 2 样');
    const o: Offer = { kind: 'G', value: n, label: `石币 ${n}` };
    if (i >= 0) this.mine[i] = o; else this.mine.push(o);
    this.send(`T|@|G|1|${n}`);
    this.render();
  }
  private putPet(no: number) {
    const p = this.status.pets[no];
    if (!p || this.myConfirm) return;
    if (this.mine.some((o) => o.kind === 'P')) return this.note('宠物只能放 1 只');
    this.mine.push({ kind: 'P', value: no, label: `宠物 ${p.freeName || p.name} Lv${p.level}`, name: p.name, extra: p.freeName && p.freeName !== p.name ? `[${p.freeName}]` : '', right: `Lv:${p.level}` });
    this.send(`T|@|P|3|${no}`);
    this.render();
  }
  private confirm() {
    if (this.myConfirm) return;
    this.myConfirm = true;
    this.send('T|@|C|confirm');
    this.render();
  }
  /** 成交：把双方清单发给服务端核对 */
  private deal() {
    if (!this.myConfirm || !this.theirConfirm || this.sentK) return;
    this.sentK = true;
    this.send(`T|@|K|${this.list3(this.mine)}|${this.list3(this.theirs)}`);
    this.render();
  }
  cancel() { if (this.isOpen) { this.send('W|@'); this.setOpen(false); } }

  private noteText = '';
  private note(t: string) { this.noteText = t; showBottomLine(t); this.render(); }

  /** 从 from 开始往 step 方向找下一只能交易的宠物（骑着的不算），找不到 -1 */
  private firstPet(from: number, step: number): number {
    const pets = this.status.pets, ride = this.status.player.ridePetNo ?? -1;
    for (let k = 0; k < pets.length; k++) {
      const i = ((from + k * step) % pets.length + pets.length) % pets.length;
      if (pets[i] && i !== ride) return i;
    }
    return -1;
  }

  render() {
    if (!this.isOpen) return;
    if (document.documentElement.classList.contains('skin') && meta(26328)) return this.viewOpp && meta(26329) ? this.renderView() : this.renderSkin();
    this.root.classList.remove('sk-full');
    const r = this.root;
    r.replaceChildren();
    const h = (tag: string, cls: string, text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
    r.append(h('div', 'title', '交易'), h('div', 'sk-who', `和 ${this.opp.name} 交易`));
    const cols = h('div', 'tcols');
    const colMine = h('div', 'tcol'), colTheirs = h('div', 'tcol');
    colMine.append(h('div', 'k', `我放的${this.myConfirm ? '（已确认）' : ''}`));
    for (const o of this.mine) colMine.append(h('div', 'offer', o.label));
    colTheirs.append(h('div', 'k', `${this.opp.name} 放的${this.theirConfirm ? '（已确认）' : ''}`));
    for (const o of this.theirs) colTheirs.append(h('div', 'offer', o.label));
    if (!this.theirs.length) colTheirs.append(h('div', 'empty', '（还没放东西）'));
    cols.append(colMine, colTheirs);
    r.append(cols);

    if (!this.myConfirm) {
      const ctl = h('div', 'tctl');
      // 道具：背包里的
      const sel = document.createElement('select');
      sel.append(new Option('选一件道具…', ''));
      this.status.items.forEach((it, i) => { if (it && i >= EQUIP_SLOTS) sel.append(new Option(`${it.name}${it.pile > 1 ? ' ×' + it.pile : ''}`, String(i))); });
      const bi = h('button', '', '放道具') as HTMLButtonElement;
      bi.onclick = () => { if (sel.value) this.putItem(Number(sel.value)); };
      const gold = document.createElement('input');
      gold.type = 'number'; gold.min = '1'; gold.placeholder = `石币（有 ${this.status.player.gold ?? 0}）`;
      const bg = h('button', '', '放石币') as HTMLButtonElement;
      bg.onclick = () => this.putGold(Math.floor(Number(gold.value)));
      const ps = document.createElement('select');
      ps.append(new Option('选一只宠物…', ''));
      this.status.pets.forEach((p, i) => { if (p) ps.append(new Option(`${p.freeName || p.name} Lv${p.level}${this.status.battlePet === i ? '（出战中）' : ''}`, String(i))); });
      const bp = h('button', '', '放宠物') as HTMLButtonElement;
      bp.onclick = () => { if (ps.value) this.putPet(Number(ps.value)); };
      const row = (...els: HTMLElement[]) => { const d = h('div', 'trow'); d.append(...els); return d; };
      ctl.append(row(sel, bi), row(gold, bg), row(ps, bp));
      r.append(ctl);
    }
    if (this.noteText) r.append(h('div', 'note', this.noteText));
    const btns = h('div', 'buttons');
    const bc = h('button', '', '锁定') as HTMLButtonElement;   // 锁定后按钮变灰，上面“我放的（已确认）”写着
    bc.disabled = this.myConfirm; bc.onclick = () => this.confirm();
    const bd = h('button', '', '成交') as HTMLButtonElement;
    if (this.sentK) bd.title = '等对方成交…';
    bd.disabled = !(this.myConfirm && this.theirConfirm) || this.sentK; bd.onclick = () => this.deal();
    const bx = h('button', '', '取消') as HTMLButtonElement;
    bx.onclick = () => this.cancel();
    btns.append(bc, bd, bx);
    r.append(btns);
  }

  /** 原版交易窗：底图 26328（620×413），上面对方、下面我方清单，右上宠物资料和石币，右下自己的道具格 */
  private renderSkin() {
    const r = this.root;
    r.classList.add('sk-full'); delete r.dataset.view;
    r.replaceChildren();
    const k = kit(r);
    const RED = FONT_PAL[6], PURPLE = FONT_PAL[2];
    // 双方名字（紫字，照原版 x+5）
    k.txt(this.opp.name, 5, 6, 118, 'left', PURPLE);
    k.txt(this.status.player.name ?? '', 5, 193, 118, 'left', PURPLE);
    // 清单：每行 29 高，名字 x12、第二栏 x102、右栏 x220（道具写耐久、宠物写 Lv、石币写 Gold）
    const list = (offers: Offer[], y0: number) => offers.slice(0, 5).forEach((o, j) => {
      const y = y0 + j * 29;
      if (o.kind === 'G') { k.txt('石币', 12, y, 88, 'left'); k.txt(o.value, 102, y, 110, 'left'); k.txt('Gold', 220, y, 64, 'left'); return; }
      k.txt(o.name ?? o.label, 12, y, o.extra ? 88 : 204, 'left');
      if (o.extra) k.txt(o.extra, 102, y, 116, 'left', RED);
      if (o.right) k.txt(o.right, 220, y, 64, 'left');
    });
    list(this.theirs, 40);
    list(this.mine, 228);
    // 两条卷轴（原版清单能滚；这版服务端每边最多 3 样，用不着滚，只摆样子）
    for (const [up, down, knob] of [[42, 176, 67], [232, 366, 257]]) {
      k.pic(26331, 288, up - 14); k.pic(26332, 288, down - 14); k.pic(26333, 290, knob - 11);
    }
    // 交易进行到哪一步（红字，原版 x+220/x+210, y+194）
    const state = this.sentK ? '交易确认' : this.myConfirm && this.theirConfirm ? '最后交易确认' : this.myConfirm ? '锁定交易' : this.theirConfirm ? '对方锁定交易' : '';
    if (state) k.txt(state, state.length > 4 ? 190 : 210, 194, 90, 'right', RED);

    // 宠物资料：自己的（左右箭头换）；对方放的在「檢視」窗里看
    const mp = this.petIdx >= 0 ? this.status.pets[this.petIdx] : null;
    const pv = mp ? { gfx: mp.gfx, name: mp.freeName || mp.name, level: mp.level, atk: mp.atk, def: mp.def, quick: mp.quick, trn: 0, maxHp: mp.maxHp } : null;
    if (pv) {
      k.sprite(pv.gfx, 388, 165);
      k.txt(pv.name, 330, 33, 128, 'center', pv.trn ? FONT_PAL[1] : '');
      [pv.level, pv.atk, pv.def, pv.quick, pv.maxHp].forEach((v, i) => k.txt(v, 478, 105 + i * 24, 31, 'right'));
    }
    {
      k.btn(26180, 26181, 456, 63, '上一只宠物', '看上一只宠物', () => { this.petIdx = this.firstPet(this.petIdx - 1, -1); this.render(); });
      k.btn(26182, 26183, 490, 63, '下一只宠物', '看下一只宠物', () => { this.petIdx = this.firstPet(this.petIdx + 1, 1); this.render(); });
      if (!this.myConfirm && this.petIdx >= 0) k.btn(26062, 26063, 366, 198, '放宠物', '把这只宠物放上交易', () => this.putPet(this.petIdx));
    }

    // 石币：上框是身上的（%7d），下框是要放的（点框可以直接打数字），上下箭头加减，「放置」放上去
    k.txt(this.status.player.gold ?? 0, 534, 65, 72, 'right');
    const gi = k.pos(document.createElement('input'), 534, 118, 72, 18);
    gi.className = 'sk-gold'; gi.inputMode = 'numeric'; gi.value = String(this.dropGold); gi.disabled = this.myConfirm;
    gi.onfocus = () => gi.select();
    gi.oninput = () => { const n = Math.max(0, Math.min(Math.floor(Number(gi.value.replace(/\D/g, '')) || 0), this.status.player.gold ?? 0)); this.dropGold = n; };
    gi.onblur = () => { gi.value = String(this.dropGold); };
    gi.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') this.putGold(this.dropGold); };
    r.append(gi);
    if (!this.myConfirm) {
      const step = (d: number) => { this.dropGold = Math.max(0, Math.min(this.dropGold + d, this.status.player.gold ?? 0)); this.render(); };
      k.btn(26064, 26065, 554, 93, '石币加', '要放的石币加 1（按住 Shift 加 100）', () => step((window.event as MouseEvent | undefined)?.shiftKey ? 100 : 1));
      k.btn(26066, 26067, 579, 93, '石币减', '要放的石币减 1（按住 Shift 减 100）', () => step((window.event as MouseEvent | undefined)?.shiftKey ? -100 : -1));
      k.btn(26062, 26063, 563, 156, '放石币', '把下框里的石币放上交易', () => this.putGold(this.dropGold));
    }

    // 自己的道具：一页 5×3，放上去的那件从格子里拿掉（原版 itemflag）；双击放上交易，鼠标指着在底部写名字和说明
    const items = this.status.items;
    const pages = Math.max(1, Math.min(3, Math.ceil(Math.max(items.length - EQUIP_SLOTS, BAG_PAGE) / BAG_PAGE)));
    if (this.page >= pages) this.page = 0;
    const put = new Set(this.mine.filter((o) => o.kind === 'I').map((o) => o.value));
    for (let n = 0; n < BAG_PAGE; n++) {
      const slot = EQUIP_SLOTS + this.page * BAG_PAGE + n, it = items[slot];
      if (!it || put.has(slot)) continue;
      const cx = GRID_X0 + (n % 5) * GRID_DX, cy = GRID_Y0 + Math.floor(n / 5) * GRID_DY;
      const c = k.pos(document.createElement('div'), cx - 24, cy - 24, 48, 47);
      c.className = 'sk-cell'; c.dataset.slot = String(slot);
      k.sprite(it.gfx, cx, cy);   // 图画在格子底下，格子透明、只管鼠标
      r.append(c);
      if (it.pile > 1) c.append(k.pos(Object.assign(document.createElement('span'), { className: 'sv pile', textContent: String(it.pile) }), 34, 18, 20));
      c.onpointerenter = () => showBottomLine(`${itemLabel(it.name)}　${it.memo ?? ''}`);
      c.onpointerleave = () => showBottomLine('');
      c.ondblclick = () => this.putItem(slot);
    }
    if (pages > 1) for (let i = 0; i < pages; i++) {
      const t = k.pos(document.createElement('button'), 600, 250 + i * 50, 18, 44);
      t.className = 'sk-page sk-page-r' + (i === this.page ? ' on' : ''); t.textContent = String(i + 1);
      t.onclick = () => { this.page = i; this.render(); };
      r.append(t);
    }

    // 下面一排：LOCK（双方都锁了变 OK！）、檢視、取消（中心 x 59/150/240，y 390）
    if (!this.myConfirm) k.btn(26300, null, 19, 382, '锁定', '锁定交易：锁了就不能再放东西', () => this.confirm());
    else if (this.theirConfirm && !this.sentK) k.btn(26093, null, 19, 382, '成交', '双方都锁定了，按下成交', () => this.deal());
    k.btn(26347, null, 110, 382, '检视', '看对方放的东西（宠物的能力和技能、道具说明）', () => {
      const items = this.theirs.filter((o) => o.kind === 'I');
      this.viewSel = this.oppPet ? { pet: true, item: -1 } : { pet: false, item: items.length ? 0 : -1 };
      this.viewOpp = true; this.render();
    });
    k.btn(26050, null, 200, 382, '取消', '取消交易', () => this.cancel());
  }

  /** 原版检视窗（menu.cpp SecondTradeWnd，底图 26329 TRADE VIEW）：右上对方的宠物（5 行，这版服务端最多 1 只），
   *  右下对方的道具 5×3，左边看选中的那样（宠物：图、名字、Lv/血/攻/防/敏、技能格；道具：图、名字、数量、说明、耐久），
   *  左下 Stone 框是对方放的石币；下面 LOCK/OK、返回、取消。坐标照原版窗口坐标（底图比窗口高 1，y 都 +1） */
  private renderView() {
    const r = this.root;
    r.classList.add('sk-full'); r.dataset.view = '1';
    r.replaceChildren();
    const k = kit(r);
    const at = (g: number, cx: number, cy: number) => { const m = meta(g); if (m) k.pic(g, cx + m.ox, cy + 1 + m.oy); };
    const bt = (g: number, cx: number, cy: number, label: string, tip: string, fn: () => void) => { const m = meta(g) ?? { ox: -40, oy: -8 }; k.btn(g, null, cx + m.ox, cy + 1 + m.oy, label, tip, fn); };
    const t = (v: unknown, x: number, y: number, w: number, align = 'left', color = '') => k.txt(v, x, y + 1, w, align as 'left', color);
    const pet = this.oppPet;
    const items = this.theirs.filter((o) => o.kind === 'I');
    const gold = this.theirs.find((o) => o.kind === 'G');
    // 右上：对方的宠物，一行 42 高；名字按转生上色，第二行 攻 防 敏 血 Lv
    if (pet) {
      const hit = k.pos(document.createElement('div'), 320, 13, 280, 40);
      hit.className = 'sk-hit sk-row' + (this.viewSel.pet ? ' on' : '');
      hit.onclick = () => { this.viewSel = { pet: true, item: -1 }; this.render(); };
      r.append(hit);
      const c = FONT_PAL[pet.trn] ?? '';
      t(pet.name, 322, 13, 260, 'left', c).style.pointerEvents = 'none';
      if (pet.trn) t(pet.trn === 1 ? '一转' : '二转', 574, 13, 40, 'left', FONT_PAL[2]);
      ([[pet.atk, 345, 3], [pet.def, 398, 3], [pet.quick, 451, 3], [pet.maxHp, 504, 4], [pet.level, 558, 3]] as const)
        .forEach(([v, x, n]) => t(Math.abs(v), x, 33, n * 8, 'right', c).style.pointerEvents = 'none');
    }
    // 右下：对方的道具（格子中心照底图石块摆，原版 hitbox 51 一格）
    items.slice(0, 15).forEach((o, n) => {
      const cx = 357 + (n % 5) * 52, cy = 266 + Math.floor(n / 5) * 47;
      if (o.gfx) k.sprite(o.gfx, cx, cy);
      const c = k.pos(document.createElement('div'), cx - 25, cy - 23, 50, 46);
      c.className = 'sk-cell' + (!this.viewSel.pet && this.viewSel.item === n ? ' on' : ''); c.title = o.name ?? '';
      c.onclick = () => { this.viewSel = { pet: false, item: n }; this.render(); };
      r.append(c);
    });
    // 左边：选中的那样
    if (this.viewSel.pet && pet) {
      k.sprite(pet.gfx, 215, 131);
      at(26336, 95, 40); t(pet.name, 55, 30, 200, 'left');
      at(26335, 55, 70); t(pet.level, 55, 62, 24, 'right');
      if (pet.trn) t(pet.trn === 1 ? '一转' : '二转', 90, 62, 40, 'left', FONT_PAL[2]);
      at(26346, 55, 100); t(pet.maxHp, 55, 92, 32, 'right');
      at(26338, 55, 130); t(pet.atk, 55, 124, 24, 'right');
      at(26334, 55, 160); t(pet.def, 55, 154, 24, 'right');
      at(26337, 55, 190); t(pet.quick, 55, 184, 24, 'right');
      // 技能格：前 4 格在左（技1~4），有第 5 格以上才画右边（技5~7），名字 x65 / x195
      for (let j = 0; j < 4; j++) at(26339 + j, 100, 220 + j * 30);
      for (let j = 4; j < Math.min(7, pet.slot); j++) at(26343 + j - 4, 230, 220 + (j - 4) * 30);
      pet.skills.forEach((nm, j) => { if (nm && nm !== '(null)') t(nm, j < 4 ? 65 : 195, 212 + (j < 4 ? j : j - 4) * 30, 120, 'left'); });
      if (pet.slot === 0 && !pet.skills.length) t('（服务端没发技能，要补丁 0042）', 24, 340 - 30, 260, 'left', FONT_PAL[7]);
    } else if (!this.viewSel.pet && items[this.viewSel.item]) {
      const o = items[this.viewSel.item];
      if (o.gfx) k.sprite(o.gfx, 80, 91);
      t(o.name ?? '', 50, 120, 240, 'left');
      if (o.extra) t(`[${o.extra}]`, 50, 140, 240, 'left', FONT_PAL[6]);
      const memo = o.memo ?? '';
      for (let i = 0, n = 0; i < memo.length && n < 2; i += 28, n++) t(memo.slice(i, i + 28), 50, 160 + n * 40, 260, 'left');
      if (o.right) t(`耐久度：${o.right}`, 50, 240, 240, 'left');
    } else t(pet || items.length ? '点右边的宠物或道具来看' : '对方还没放东西', 24, 30, 260, 'left', FONT_PAL[7]);
    // 左下：对方放的石币（原版 %7d, x95 y336）
    if (gold) t(gold.value, 80, 336, 76, 'right');
    // 交易进行到哪一步（跟主窗一样的红字，放在 Stone 框右边）
    const state = this.sentK ? '交易确认' : this.myConfirm && this.theirConfirm ? '最后交易确认' : this.myConfirm ? '锁定交易' : this.theirConfirm ? '对方锁定交易' : '';
    if (state) t(state, 170, 336, 130, 'left', FONT_PAL[6]);
    // 下面一排：LOCK/OK（x63）、返回（x159）、取消（x254），y 380
    if (!this.myConfirm) bt(26300, 63, 380, '锁定', '锁定交易：锁了就不能再放东西', () => this.confirm());
    else if (this.theirConfirm && !this.sentK) bt(26093, 63, 380, '成交', '双方都锁定了，按下成交', () => this.deal());
    bt(26348, 159, 380, '返回', '回交易窗', () => { this.viewOpp = false; this.render(); });
    bt(26050, 254, 380, '取消', '取消交易', () => this.cancel());
  }

  snapshot() { return { open: this.isOpen, opp: this.opp, mine: this.mine, theirs: this.theirs, myConfirm: this.myConfirm, theirConfirm: this.theirConfirm, sentK: this.sentK }; }
}
