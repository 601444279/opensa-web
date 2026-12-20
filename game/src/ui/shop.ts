// 道具店（买、卖）。开着方向 D 皮肤时照原版 login.cpp 的 shopWindow1~10 摆（renderSkin），没皮肤时是简易版。
// 协议照服务端 npc/npc_itemshop.c 和原版客户端 system/login.cpp 的 serverWindowType5 / shopWindow*：
//   菜单窗（类型 6）：店名|招呼语|声望            回复 "1" 买 / "2" 卖 / "3" 离开
//   买卖窗（类型 7）：0|1|序号|店名|招呼|买的提示|问数量|等级不够|确认|满了|  再每个商品 7 段：名字|0|等级|价格|图|说明|声望|
//                   1|1|序号|店名|招呼|卖的提示|钱多|确认|  再每件身上道具 7 段：名字|能否卖|价格|图|说明|背包格|堆叠数|
//                   "0|0" / "1|0"：刚买/卖成功，窗口接着开着
//   买：回复 "第几个(从1数)|数量"；卖：回复 "背包格|数量"；关窗：回复 "0"。按钮位一律填 0。
import type { ServerWindow } from '../net/session.ts';
import { WIN } from '../net/session.ts';
import { iconUrl, kit, FONT_PAL } from './panels.ts';
import { meta, showBottomLine } from './skin.ts';
import type { StatusStore } from '../net/status.ts';
import { EQUIP_SLOTS, GOLD_MAX } from '../net/status.ts';
import { hasMedicineWater, meatToSell, isMeat } from './meat_keep.ts';

interface Goods { name: string; level: number; price: number; gfx: number; info: string; key: number; count: number }
/** 原版商店的几个小窗：数量（shopWindow3/10）、等级不够（4）、确认（5）、满了（6）、钱太多（8） */
type Sub = 'list' | 'qty' | 'lvl' | 'confirm' | 'full' | 'rich' | 'meat';
/** 一键卖肉（12-11 老板）：名字以“肉”结尾的都算（打怪掉的“XX的肉”、一口肉、乾燥肉等；套餐、串烧不算） */

const PAGE = 8;            // 原版 MAX_SHOP_ITEM：一页 8 行

export class ShopUI {
  private box: HTMLDivElement;
  private win: ServerWindow | null = null;
  private mode: 'menu' | 'buy' | 'sell' = 'menu';
  private goods: Goods[] = [];
  private title = '';
  private note = '';
  onReply: (w: ServerWindow, select: number, data: string) => void = () => {};
  onOpenChange: (open: boolean) => void = () => {};
  gold: () => number = () => 0;
  /** 队里第 i 个人（1 起）的名字。服务端补丁 0084：你当队长卖东西时队友背包也列出来，背包格 = i*100+格子，名字前标上是谁的 */
  memberName: (i: number) => string = () => '队友';
  /** 能买给谁（服务端补丁 0085）：第一个是你自己（idx 0），后面是队里的伙伴（idx = 队里第几个）。钱都从你身上扣 */
  buyers: () => { idx: number; name: string; status: StatusStore }[] = () => [];
  private buyFor = 0;
  status: StatusStore | null = null;
  private greet = '';             // 招呼语（菜单窗第二行）
  private msgs: string[] = [];    // 列表提示、问数量、等级不够、确认、满了 / 卖：列表提示、钱多、确认
  private sub: Sub = 'list';
  private page = 0;
  private sel: Goods | null = null;
  private cnt = 1;
  private hover: Goods | null = null;
  /** 一键卖肉排队：一次只卖一格，等服务端回“交易完成”再卖下一格 */
  private meatQ: Goods[] = [];
  /** 12-16 老板：进道具店自动卖多的肉（12-16 改成全卖，不留，ui/meat_keep.ts）。autoDone：这次进店已经自动卖过，免得回到菜单又卖一遍 */
  private autoDone = false;
  private autoSelling = false;
  private autoFromMenu = false;   // 从菜单自动进的卖页：卖完要回菜单；直接开的卖页（比如柯奥肉店）卖完就停在列表
  private autoGot = { n: 0, gold: 0 };

  constructor(host: HTMLElement) {
    this.box = document.createElement('div');
    this.box.id = 'shop';
    this.box.className = 'panel';
    this.box.hidden = true;
    host.appendChild(this.box);
  }

  /** DialogUI.special 用：是商店窗口就接手 */
  handle(w: ServerWindow): boolean {
    // 限定商店（服务端 npc_itemshop.c 店设定里有 LIMITSHOP，比如柯奥的肉店只收肉）发类型 8，格式和 7 一样
    const main = w.type === WIN.SHOPMAIN || w.type === WIN.LIMITSHOPMAIN;
    if (w.type !== WIN.SHOPMENU && !main) return false;
    const p = w.text.split('|');
    if (w.type === WIN.SHOPMENU) {
      this.mode = 'menu'; this.title = p[0]; this.note = p[1] ?? ''; this.greet = p[1] ?? ''; this.goods = [];
      if (!this.win) this.autoDone = false;   // 新进的店
      if (!this.autoDone && this.hasExtraMeat()) {
        // 自动去「卖」那页把多的肉卖掉，卖完回菜单（服务端回 "0" 就是回到菜单）
        this.autoDone = true; this.autoSelling = true; this.autoFromMenu = true; this.autoGot = { n: 0, gold: 0 };
        this.win = w; this.note = '自动卖多的肉…';
        this.render(); this.box.hidden = false; this.onOpenChange(true);
        this.send('2');
        return true;
      }
    } else if (p[1] === '0') {
      // 刚交易成功：服务端不重发列表，原版客户端是自己在本地改列表
      this.note = this.meatQ.length ? `卖肉中…还剩 ${this.meatQ.length} 格` : '交易完成';
      this.sub = 'list';
    } else {
      this.mode = p[0] === '0' ? 'buy' : 'sell';
      this.title = p[3]; this.note = p[5] ?? '';
      this.greet = p[4] ?? '';
      this.msgs = this.mode === 'buy' ? [p[5], p[6], p[7], p[8], p[9]].map((x) => x ?? '') : [p[5], p[6], p[7]].map((x) => x ?? '');
      this.sub = 'list'; this.page = 0; this.sel = null; this.hover = null;
      const head = this.mode === 'buy' ? 10 : 8;
      this.goods = [];
      for (let i = head; i + 7 <= p.length; i += 7) {
        if (!p[i]) break;
        if (this.mode === 'buy') this.goods.push({ name: p[i], level: +p[i + 2], price: +p[i + 3], gfx: +p[i + 4], info: p[i + 5], key: this.goods.length + 1, count: 0 });
        else if (p[i + 1] === '0') {
          const key = +p[i + 5];
          const name = key >= 100 ? `${this.memberName(Math.floor(key / 100))}·${p[i]}` : p[i];
          this.goods.push({ name, level: 0, price: +p[i + 2], gfx: +p[i + 3], info: p[i + 4], key, count: +p[i + 6] || 1 });
        }
      }
    }
    if (main && p[1] !== '0') this.meatQ = [];   // 重新开了列表，旧队列作废
    this.win = w;
    this.render();
    this.box.hidden = false;
    this.onOpenChange(true);
    if (main && p[1] === '0' && this.meatQ.length) setTimeout(() => this.sellNextMeat(), 80);
    else if (main && p[1] !== '0' && this.mode === 'sell' && !this.autoDone && !this.autoSelling) {
      // 直接打开的卖页（没有菜单的店）：头一次打开也自动卖多的肉
      this.autoDone = true; this.autoSelling = true; this.autoFromMenu = false; this.autoGot = { n: 0, gold: 0 };
      this.startAutoSell();
    } else if (main && this.autoSelling && this.mode === 'sell') {
      if (p[1] === '0' && !this.meatQ.length) this.finishAuto();
      else if (p[1] !== '0') this.startAutoSell();
    } else if (main && this.autoSelling) this.finishAuto();   // 不是卖的页（不该出现）：收手
    return true;
  }

  private meats() { return this.mode === 'sell' ? this.goods.filter((g) => isMeat(g.name)) : []; }
  /** 确认框里说是谁的肉：有队友的就写“你和队友身上”（补丁 0084） */
  private meatWho() { return this.meats().some((g) => g.key >= 100) ? '你和队友身上' : '身上'; }
  private meatTotal() { return this.meats().reduce((n, g) => n + g.price * Math.max(1, g.count), 0); }
  /** 点「卖掉所有肉」：先弹确认 */
  private askSellMeat() {
    const m = this.meats();
    if (!m.length) { showBottomLine('身上没有肉'); return; }
    if (this.gold() + this.meatTotal() > GOLD_MAX) { this.sub = 'rich'; return this.render(); }
    this.sub = 'meat'; this.render();
  }
  private startSellMeat() {
    this.meatQ = [...this.meats()];
    this.sub = 'list';
    this.sellNextMeat();
  }
  private sellNextMeat() {
    const g = this.meatQ.shift();
    if (!g || !this.win) { this.meatQ = []; return; }
    this.send(`${g.key}|${Math.max(1, g.count)}`);
    // 自动卖的队列里是拷贝（可能只卖一格里的几块）：按背包格找原来那行扣掉
    const orig = this.goods.find((x) => x.key === g.key);
    if (orig && orig !== g) orig.count -= Math.max(1, g.count);
    this.goods = this.goods.filter((x) => x !== g && x.count > 0);
    this.note = '…';
    this.render();
  }

  /** 你和队里伙伴身上有没有多出来的肉（看背包，不用等卖的列表） */
  private hasExtraMeat(): boolean {
    const who = this.buyers().length ? this.buyers().map((b) => b.status) : this.status ? [this.status] : [];
    return who.some((st) => meatToSell(st.items.flatMap((it, i) => it && i >= EQUIP_SLOTS ? [{ key: i, name: it.name, memo: it.memo, price: 0, count: it.pile || 1 }] : [])).length > 0);
  }
  /** 卖的列表到了：按人分组排队卖，给带治愈之水的角色保留配方 */
  private startAutoSell() {
    const byOwner = new Map<number, Goods[]>();
    for (const g of this.goods) { const o = g.key >= 100 ? Math.floor(g.key / 100) : 0; byOwner.set(o, [...(byOwner.get(o) ?? []), g]); }
    const q: Goods[] = [];
    for (const [owner, list] of byOwner) {
      const st = this.buyers().find(b => b.idx === owner)?.status ?? (owner === 0 ? this.status : null);
      const water = hasMedicineWater(st?.items ?? []);
      for (const { s, n } of meatToSell(list.map((g) => ({ key: g.key, name: g.name, memo: g.info, price: g.price, count: g.count })), water)) {
        const g = list.find((x) => x.key === s.key)!;
        q.push({ ...g, count: n });
      }
    }
    const total = q.reduce((a, g) => a + g.price * g.count, 0);
    if (!q.length || this.gold() + total > GOLD_MAX) { this.finishAuto(); return; }
    this.autoGot = { n: q.reduce((a, g) => a + g.count, 0), gold: total };
    this.meatQ = q;
    this.sellNextMeat();
  }
  private finishAuto() {
    this.autoSelling = false;
    if (this.autoGot.n) showBottomLine(`自动卖了 ${this.autoGot.n} 块肉，得 ${this.autoGot.gold} 石币`);
    if (this.autoFromMenu) this.send('0');   // 回店铺菜单，玩家接着买东西
    else { this.note = this.autoGot.n ? '多的肉卖掉了' : this.note; this.render(); }
  }

  private send(data: string) { if (this.win) this.onReply(this.win, 0, data); }

  leave() {
    if (!this.win) return;
    this.send(this.mode === 'menu' ? '3' : '0');
    this.win = null;
    this.autoDone = false; this.autoSelling = false; this.meatQ = [];
    this.box.hidden = true;
    this.onOpenChange(false);
  }

  private trade(g: Goods) {
    this.send(`${g.key}|1${this.buySuffix()}`);
    if (this.mode === 'sell') { g.count -= 1; if (g.count <= 0) this.goods = this.goods.filter((x) => x !== g); }
    this.note = '…';
    this.render();
  }

  render() {
    if (document.documentElement.classList.contains('skin') && meta(26138)) return this.renderSkin();
    this.box.classList.remove('sk-full');
    const box = this.box;
    box.replaceChildren();
    box.dataset.mode = this.mode;   // 皮肤按模式换底图：菜单 26140，列表 26139
    // 标题木牌是固定字（商店 / 买东西 / 卖东西，方向 D 的图），店名写在下面
    const h = document.createElement('div'); h.className = 'title';
    h.textContent = this.mode === 'buy' ? '买东西' : this.mode === 'sell' ? '卖东西' : '商店';
    const shopName = document.createElement('div'); shopName.className = 'sk-who'; shopName.textContent = this.title;
    const note = document.createElement('div'); note.className = 'note'; note.textContent = `${this.note}　（石币 ${this.gold()}）`;
    box.append(h, shopName, note);
    if (this.mode === 'menu') {
      const bar = document.createElement('div'); bar.className = 'buttons';
      for (const [label, data] of [['买东西', '1'], ['卖东西', '2']]) {
        const b = document.createElement('button'); b.textContent = label;
        b.onclick = () => { this.send(data); this.win = null; };
        bar.appendChild(b);
      }
      const close = document.createElement('button'); close.textContent = '离开'; close.onclick = () => this.leave();
      bar.appendChild(close);
      box.appendChild(bar);
      return;
    }
    const list = document.createElement('div'); list.className = 'goods';
    if (!this.goods.length) list.textContent = this.mode === 'sell' ? '身上没有能卖的东西' : '没有商品';
    for (const g of this.goods) {
      const row = document.createElement('div'); row.className = 'good';
      const img = document.createElement('img'); iconUrl(g.gfx).then((u) => { if (u) img.src = u; });
      const name = document.createElement('span'); name.className = 'gname';
      name.textContent = this.mode === 'sell' && g.count > 1 ? `${g.name} ×${g.count}` : g.name;
      name.title = g.info;
      const price = document.createElement('span'); price.className = 'price'; price.textContent = `${g.price} 石币`;
      const b = document.createElement('button'); b.textContent = this.mode === 'buy' ? '买' : '卖';   // 一次一个（原版也是一个一个点）
      if (this.mode === 'buy' && g.price > this.gold()) b.disabled = true;
      b.onclick = () => this.trade(g);
      row.append(img, name, price, b);
      list.appendChild(row);
    }
    box.appendChild(list);
    box.appendChild(note);   // 原版列表下面那一格放说明和石币
    const bar = document.createElement('div'); bar.className = 'buttons';
    // 列表里关掉相当于回复 "0"，服务端会回到店铺菜单（npc_itemshop.c 买/卖失败分支），所以叫"返回"
    const close = document.createElement('button'); close.textContent = '返回'; close.onclick = () => this.leave();
    bar.appendChild(close);
    if (this.mode === 'sell' && this.meats().length) {
      const mb = document.createElement('button'); mb.textContent = `卖掉所有肉（${this.meatTotal()} 石币）`;
      mb.onclick = () => { if (this.gold() + this.meatTotal() > GOLD_MAX) { showBottomLine('钱太多了，卖不了'); return; } if (confirm(`把${this.meatWho()} ${this.meats().length} 格肉全卖掉，一共 ${this.meatTotal()} 石币？`)) this.startSellMeat(); };
      bar.appendChild(mb);
    }
    box.appendChild(bar);
  }

  /** 现在买给谁：找不到（离队了）就退回自己 */
  private buyer() {
    const list = this.buyers();
    return list.find((b) => b.idx === this.buyFor) ?? list[0] ?? null;
  }
  /** 回复里的第三段：买给队友时带上他在队里的位置 */
  private buySuffix() { const b = this.mode === 'buy' ? this.buyer() : null; return b && b.idx > 0 ? `|${b.idx}` : ''; }
  private freeSlots(): number {
    const items = (this.mode === 'buy' ? this.buyer()?.status : null)?.items ?? this.status?.items ?? [];
    let n = 0;
    for (let i = EQUIP_SLOTS; i < Math.max(items.length, EQUIP_SLOTS + 15); i++) if (!items[i]) n++;
    return n;
  }

  /** 点了列表里的一行：买先查满了/等级，再问数量、再确认；卖能叠的问数量，再确认（原版 serverWindowType5 的流程） */
  private pick(g: Goods) {
    const gold = this.gold();
    this.sel = g; this.cnt = 1;
    if (this.mode === 'buy') {
      if (g.price > gold) return;
      if (this.freeSlots() <= 0) { this.sub = 'full'; return this.render(); }
      if (g.level > ((this.buyer()?.status ?? this.status)?.player.level ?? 0)) { this.sub = 'lvl'; return this.render(); }
      this.sub = 'qty';
    } else {
      if (gold + g.price > GOLD_MAX) { this.sub = 'rich'; return this.render(); }
      this.sub = g.count > 1 ? 'qty' : 'confirm';
    }
    this.render();
  }
  private maxCnt(): number {
    const g = this.sel; if (!g) return 1;
    if (this.mode === 'sell') return Math.max(1, Math.min(g.count, g.price > 0 ? Math.floor((GOLD_MAX - this.gold()) / g.price) : g.count));
    return Math.max(1, Math.min(this.freeSlots(), g.price > 0 ? Math.floor(this.gold() / g.price) : 99));
  }
  private commit() {
    const g = this.sel; if (!g) return;
    this.send(`${g.key}|${this.cnt}${this.buySuffix()}`);
    if (this.mode === 'sell') { g.count -= this.cnt; if (g.count <= 0) this.goods = this.goods.filter((x) => x !== g); }
    this.sel = null; this.sub = 'list';
    this.render();
  }

  /** 原版样子：菜单是 4×3 格的石框小窗，列表 26138，数量 26140，提示是 6×2 格的石框小窗 */
  private renderSkin() {
    const box = this.box;
    box.replaceChildren();
    box.classList.add('sk-full');
    const sub = this.mode === 'menu' ? 'menu' : this.sub;
    box.dataset.mode = this.mode; box.dataset.sub = sub;
    const k = kit(box);
    const gold = this.gold(), lv = this.status?.player.level ?? 0;
    const center = (t: string, y: number, w: number) => k.txt(t, 0, y, w, 'center');
    const frame = () => box.append(Object.assign(document.createElement('div'), { className: 'sk-win sk-frame' }));
    if (sub === 'menu') {
      frame();
      center(this.title, 12, 256); center(this.greet, 32, 256);
      k.btn(26098, null, 88, 66, '买东西', '买东西', () => { this.send('1'); this.win = null; });
      k.btn(26097, null, 88, 90, '卖东西', '卖东西', () => { this.send('2'); this.win = null; });
      k.btn(26096, null, 88, 114, '离开', '离开商店', () => this.leave());
      return;
    }
    const g = this.sel;
    if (sub === 'lvl' || sub === 'confirm' || sub === 'full' || sub === 'rich' || sub === 'meat') {
      frame();
      const text = sub === 'meat' ? `把${this.meatWho()} ${this.meats().length} 格肉全卖掉，一共 ${this.meatTotal()} Ｓ，可以吗？` : sub === 'lvl' ? this.msgs[2] : sub === 'full' ? this.msgs[4] : sub === 'rich' ? this.msgs[1] : this.msgs[this.mode === 'buy' ? 3 : 2];
      const tb = k.pos(Object.assign(document.createElement('div'), { className: 'sv memo', textContent: text }), 20, 20, 344, 40);
      box.append(tb);
      if (sub === 'full' || sub === 'rich') { k.btn(26094, null, 152, 64, '确定', '确定', () => { this.sub = 'list'; this.render(); }); return; }
      k.btn(26094, null, 88, 64, '是', '是', () => {
        if (sub === 'meat') this.startSellMeat(); else if (sub === 'lvl') { this.sub = 'qty'; this.render(); } else this.commit();
      });
      k.btn(26095, null, 216, 64, '不是', '不是', () => { if (sub === 'meat') { this.sub = 'list'; return this.render(); } this.sub = sub === 'confirm' && this.mode === 'buy' ? 'qty' : 'list'; if (sub === 'confirm' && this.mode === 'sell' && g && g.count > 1) this.sub = 'qty'; this.render(); });
      return;
    }
    if (sub === 'qty' && g) {
      // 数量窗 26140：买的时候问数量写在上面，下面「单价 x 数量 = 总价」，右下金钱
      const buy = this.mode === 'buy';
      if (buy) center(this.msgs[1], 20, 440);
      const bf = buy ? this.buyer() : null;
      k.txt(bf && bf.idx > 0 ? `${g.name}（买给${bf.name}）` : g.name, 16, 52, 280, 'left');
      k.txt(`${this.cnt} 个`, 290, 52, 50, 'right');
      k.txt(`${g.price} Ｓ x ${this.cnt} = ${g.price * this.cnt} Ｓ`, buy ? 16 : 146, 82, 290, 'left');
      k.txt('金钱', 248, 120, 40, 'left'); k.txt(`${gold} Ｓ`, 288, 120, 128, 'right');
      k.btn(26190, 26191, 348, 52, '减少', '少买一个', () => { if (this.cnt > 1) { this.cnt--; this.render(); } });
      k.btn(26188, 26189, 388, 52, '增加', '多买一个', () => { if (this.cnt < this.maxCnt()) { this.cnt++; this.render(); } });
      const okY = buy ? 132 : 112;
      k.btn(26093, null, 24, okY, '确定', '确定数量', () => { this.sub = 'confirm'; this.render(); });
      k.btn(26050, null, 124, okY, '取消', '取消', () => { this.sub = 'list'; this.sel = null; this.render(); });
      return;
    }
    // 列表 26138（原版 CG_ITEMSHOP_WIN，跟宠物技能店的 26139 一样分格、左下多一个放道具的石台；432×420，原版窗口 432×428、底图下移 4，下面的 y 都已减 4）
    const pages = Math.max(1, Math.ceil(this.goods.length / PAGE));
    if (this.page >= pages) this.page = pages - 1;
    center(this.title, 14, 432);
    box.append(k.pos(Object.assign(document.createElement('div'), { className: 'sv memo', textContent: this.msgs[0] ?? '' }), 18, 44, 220, 36));
    // 原版 "%8dＳ" 是等宽字体的右对齐，这里直接右对齐到横线右端
    k.txt('金钱', 244, 80, 40, 'left'); k.txt(`${gold} Ｓ`, 284, 80, 126, 'right');
    k.btn(26180, 26181, 16, 88, '上一页', '上一页', () => { if (this.page > 0) { this.page--; this.render(); } });
    k.btn(26182, 26183, 184, 88, '下一页', '下一页', () => { if (this.page + 1 < pages) { this.page++; this.render(); } });
    k.txt(`${this.page + 1} / ${pages} 页`, 40, 88, 144, 'center');
    if (!this.goods.length) k.txt(this.mode === 'sell' ? '身上没有能卖的东西' : '没有商品', 34, 114, 300, 'left', FONT_PAL[7]);
    this.goods.slice(this.page * PAGE, this.page * PAGE + PAGE).forEach((it, i) => {
      const y = 114 + i * 21;
      let color = FONT_PAL[0];
      if (this.mode === 'buy') { if (it.level > lv) color = FONT_PAL[6]; if (it.price > gold) color = FONT_PAL[7]; }
      const row = k.pos(document.createElement('div'), 32, y - 2, 372, 20);
      row.className = 'sk-hit sk-row'; row.dataset.name = it.name;
      row.onpointerenter = () => { this.hover = it; this.renderHover(); };
      row.onpointerleave = () => { if (this.hover === it) { this.hover = null; this.renderHover(); } };
      row.onclick = () => this.pick(it);
      box.append(row);
      k.txt(it.name, 34, y, 240, 'left', color).style.pointerEvents = 'none';
      if (this.mode === 'sell' && it.count > 1) k.txt(`x${it.count}`, 284, y, 30, 'left', color).style.pointerEvents = 'none';
      k.txt(`${it.price} Ｓ`, 312, y, 90, 'right', color).style.pointerEvents = 'none';
    });
    // 鼠标指着的那件：左下画图（中心 64,346），右边写说明（x120，y304 起一行 20）
    const hv = document.createElement('div'); hv.className = 'sk-hover'; box.append(hv);
    this.renderHover();
    k.btn(26043, null, 176, 390, '返回', '回到店铺菜单', () => this.leave());
    // 买给谁（补丁 0085）：队里有伙伴时出这个钮，点一下换人；钱都从你身上扣，等级和背包空位按那个人算
    const bl = this.mode === 'buy' ? this.buyers() : [];
    if (bl.length > 1) {
      const cur = this.buyer();
      const bb = k.pos(Object.assign(document.createElement('button'), { className: 'sk-meatall sk-buyfor', textContent: `买给：${cur?.name ?? '你'}`, title: '点一下换人：买的东西放进他的背包，钱从你身上扣' }), 300, 390, 112, 22);
      bb.onclick = () => { const i = bl.findIndex((b) => b.idx === cur?.idx); this.buyFor = bl[(i + 1) % bl.length].idx; this.render(); };
      box.append(bb);
    }
    if (this.mode === 'sell' && this.meats().length) {
      const mb = k.pos(Object.assign(document.createElement('button'), { className: 'sk-meatall', textContent: '卖掉所有肉', title: '名字以“肉”结尾的全部卖掉（会先问一次）' }), 300, 390, 112, 22);
      mb.onclick = () => this.askSellMeat();
      box.append(mb);
    }
  }
  private renderHover() {
    const hv = this.box.querySelector<HTMLElement>('.sk-hover');
    if (!hv) return;
    hv.replaceChildren();
    const g = this.hover;
    if (!g) return;
    const k = kit(hv);
    k.sprite(g.gfx, 64, 346);
    hv.append(k.pos(Object.assign(document.createElement('div'), { className: 'sv memo', textContent: g.info }), 120, 304, 290, 64));
    showBottomLine('');
  }

  get isOpen() { return this.win !== null; }
}
