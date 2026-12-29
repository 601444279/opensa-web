// 新手指引（12-11 老板：“能不能加个新手指引，不然不知道当前可以干嘛”）。
// 关键等级（10、30、80）升上去那一下弹一句，文字照两份攻略；每个角色只弹一次（随角色同步）。
// 新角色开场的几步引导老板 12-11 说不要，没做。
// “现在可以干嘛”的推荐在任务追踪条里（quest.ts recommend）。

interface Milestone { lv: number; text: string; where?: { floor: number; x: number; y: number; who: string } }
const MILESTONES: Milestone[] = [
  { lv: 10, text: '10 级了：可以去博士的研究所找恐龙博士哈鲁接委托（要带一只鲁尼帖斯，等级不限，萨伊那斯北边野外抓）。', where: { floor: 11006, x: 11, y: 11, who: '恐龙博士哈鲁' } },
  { lv: 30, text: '30 级了：可以去海底通路地下 2 楼做成人仪式；在柯奥村买张通行证（200 石币）还能去第二个岛加鲁卡。', where: { floor: 10202, x: 31, y: 13, who: '仪的值班者' } },
  { lv: 80, text: '80 级了：可以转生了。做完前面的几个大事件、身上带一只守护兽，去漆黑的洞窟地下 20 楼找精灵王。', where: { floor: 32021, x: 31, y: 28, who: '精灵王' } },
];

export class Guide {
  private box: HTMLDivElement;
  private who = '';
  private lastLv = 0;
  /** 点了“前往” */
  onGo: (floor: number, x: number, y: number, label: string) => void = () => {};

  constructor(host: HTMLElement) {
    this.box = document.createElement('div');
    this.box.id = 'guide'; this.box.hidden = true;
    host.append(this.box);
  }
  private key(k: string) { return `sa.guide.${k}.${this.who}`; }
  private seen(k: string) { try { return localStorage.getItem(this.key(k)) === '1'; } catch { return false; } }
  private mark(k: string) { try { localStorage.setItem(this.key(k), '1'); } catch { /* 无痕窗口 */ } }

  /** 进了游戏、知道是谁和几级了 */
  enter(who: string, level: number) { this.who = who; this.lastLv = level; }
  /** 等级变了：跨过 10、30、80 就弹一句（重登时不补弹，只在升上去那一下） */
  level(lv: number) {
    if (!this.who || !lv) return;
    const prev = this.lastLv; this.lastLv = lv;
    if (!prev || lv <= prev) return;
    const m = [...MILESTONES].reverse().find((x) => prev < x.lv && lv >= x.lv);
    if (m && !this.seen(`lv${m.lv}`)) { this.mark(`lv${m.lv}`); this.tip(m); }
  }

  manor(tier: number, place: string, price: number, open: () => void) {
    if (!this.who || tier < 1 || this.seen('manor' + tier)) return;
    for (let t = 1; t <= tier; t++) this.mark('manor' + t);
    this.show(`到${place}找骑乘认证官，每张骑宠证${price / 10000}万石币。背包双击使用，全队永久习得。相簿「庄园坐骑」可查位置并带路。`,
      `${tier}转80级 · 庄园骑宠证开放购买`, [['查看地点', () => { this.hide(); open(); }], ['知道了', () => this.hide()]]);
  }

  private tip(m: Milestone) {
    const btns: (readonly [string, () => void])[] = [];
    if (m.where) { const w = m.where; btns.push(['前往', () => { this.hide(); this.onGo(w.floor, w.x, w.y, w.who); }] as const); }
    btns.push(['知道了', () => this.hide()] as const);
    this.show(m.text, '新的事情可以做了', btns);
  }

  private show(text: string, tag: string, btns: readonly (readonly [string, () => void])[]) {
    this.box.replaceChildren();
    const t = document.createElement('div'); t.className = 'gtag'; t.textContent = tag;
    const p = document.createElement('div'); p.className = 'gtext'; p.textContent = text;
    const row = document.createElement('div'); row.className = 'gbtns';
    for (const [label, fn] of btns) { const b = document.createElement('button'); b.className = 'noskin'; b.textContent = label; b.onclick = fn; row.append(b); }
    this.box.append(t, p, row);
    this.box.hidden = false;
  }
  hide() { this.box.hidden = true; }
  get isOpen() { return !this.box.hidden; }
}
