import { iconUrl } from './panels.ts';

const signs = ['本村特产', '装备清仓', '好宠找主人', '补给便宜卖', '识货的来', '材料散卖'];
const errors: Record<string, string> = {
  expired: '货已换新，请重新看摊', busy: '请结束战斗或交易后由队长购买',
  sold: '这件已经卖完了', gold: '石币不够', pet: '请先腾出一个宠物栏', bag: '请先腾出一格背包',
};

export function parseOffer(line: string) {
  const [fields, memo = ''] = line.split('^');
  const [id, price, gfx, level, ...name] = fields.split(' ');
  return { id: +id, price: +price, gfx: +gfx, level: +level, name: name.join(' ').trim(),
    memo: memo.trim().split(/\s{3,}/)[0].replace(/前後/g, '左右') };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') {
  const e = document.createElement(tag); e.className = cls; e.textContent = text; return e;
}

// 位置和外观由路人系统生成，商品、报价和售罄状态都由游戏服返回。
export class VillageMarket {
  private floor = -1;
  private batch = 0;
  private types: number[] = [];
  private next = 0;
  private stall = -1;
  private seller = '';
  private box?: HTMLDivElement;
  private send: (text: string) => void;
  private gold: () => number;
  private say: (text: string) => void;
  constructor(send: (text: string) => void, gold: () => number, say: (text: string) => void) {
    this.send = send; this.gold = gold; this.say = say;
  }
  get open() { return !!this.box; }
  get stalls() { return this.types; }
  close() { this.box?.remove(); this.box = undefined; this.stall = -1; }
  enter(floor: number) {
    this.close(); this.types = []; this.floor = floor; this.next = 0;
  }
  update() {
    if (this.floor < 0 || Date.now() < this.next) return;
    this.next = Date.now() + 10000;
    this.send('@market ' + this.floor);
  }
  sign(i: number) { return '『石币』' + ['尝尝本村特产', '装备清仓啦', '好宠找主人', '出门备点药', '识货的来看看', '缺啥材料来挑'][this.types[i]]; }
  visit(i: number, seller: string) {
    this.close(); this.stall = i; this.seller = seller;
    this.send(`@market ${this.floor} ${this.batch} ${i}`);
  }
  receive(text: string) {
    const [head, ...lines] = text.split('~');
    const [action, floor, batch, ...args] = head.split(' ');
    if (action === 'no') {
      this.say(errors[floor] ?? '未能购买');
      this.close();
      if (floor === 'expired') this.next = 0;
      return;
    }
    if (+floor !== this.floor) return;
    if (action === 'town') {
      if (this.batch !== +batch) this.close();
      this.batch = +batch; this.types = args.map(Number);
      this.next = Math.max(Date.now() + 10000, (this.batch + 1) * 7200000);
      return;
    }
    if (action === 'ok') { this.say(`集市成交，花了 ${args[2]} 石币`); return; }
    if (action !== 'list' || +batch !== this.batch || +args[0] !== this.stall) return;
    this.box?.remove();
    const box = this.box = el('div', 'village-market');
    const list = el('div', 'wares');
    const detail = el('div', 'trade-view');
    const total = el('span', 'trade-price');
    const buy = el('button', 'noskin', '购买');
    const leave = el('button', 'noskin', '关闭');
    const close = () => this.close();
    leave.onclick = close;
    const refresh = new Date((this.batch + 1) * 7200000).toTimeString().slice(0, 5);
    const title = el('strong', '', this.seller + ' · ' + signs[this.types[this.stall]]);
    const note = el('span', 'trade-note', refresh + ' 换货');
    const foot = el('div', 'trade-buttons');
    foot.append(buy, leave);
    box.append(title, list, detail, note, el('span', 'trade-wallet', '石币'),
      el('span', 'trade-gold', String(this.gold())), el('span', 'trade-cost', '售价'), total, foot);
    const key = [floor, batch, args[0]].join(' ');
    const offers = lines.map(parseOffer);
    const sold = (i: number) => !!(+args[1] & (1 << i));
    const icons = offers.map(g => iconUrl(g.gfx));
    let pending = false;
    const gold = this.gold(), send = this.send;
    function select(i: number) {
      if (pending) return;
      const g = offers[i];
      Array.from(list.children).forEach((row, j) => row.classList.toggle('selected', i === j));
      const icon = el('img', ''); icon.alt = g.name;
      void icons[i].then(url => { if (url) icon.src = url; });
      const info = g.id < 0 ? '1 级宠物' : (g.level ? 'Lv.' + g.level + '  ' : '') + g.memo;
      const hint = el('small', '', sold(i) ? '已售罄' : g.price > gold ? '石币不足' :
        g.id < 0 ? '限购一只，请留一个宠物栏' : '限购一件，回售为 0 石币');
      detail.replaceChildren(icon, el('b', '', g.name), el('span', '', info), hint);
      total.textContent = String(g.price);
      buy.disabled = sold(i) || g.price > gold;
      buy.textContent = '购买';
      leave.textContent = '关闭';
      leave.onclick = close;
      buy.onclick = () => {
        hint.textContent = '花 ' + g.price + ' 石币购买？';
        buy.textContent = '确认购买';
        leave.textContent = '再看看';
        leave.onclick = () => select(i);
        buy.onclick = () => {
          pending = buy.disabled = true;
          leave.textContent = '关闭'; leave.onclick = close;
          send(`@market ${key} ${i} ${g.id} ${g.price}`);
        };
      };
    }
    offers.forEach((g, i) => {
      const row = el('button', 'noskin');
      const icon = el('img', '');
      void icons[i].then(url => { if (url) icon.src = url; });
      row.append(icon, el('span', '', g.name), el('span', '', sold(i) ? '售罄' : String(g.price)));
      if (sold(i)) row.classList.add('sold');
      row.onclick = () => select(i);
      list.append(row);
    });
    while (list.childElementCount < 6) list.append(el('div', 'empty-slot'));
    if (offers.length) select(Math.max(0, offers.findIndex((_, i) => !sold(i))));
    else { buy.disabled = true; detail.textContent = '今天的货卖完啦'; }
    document.body.append(box);
  }
}
