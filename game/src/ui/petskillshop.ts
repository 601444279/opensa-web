// 宠物技能店（M4-4）：饲育员教宠物技能。临时界面，正式界面以后由设计岗位做。
// 协议照服务端 npc/npc_petskillshop.c 和原版客户端 system/login.cpp 的 skillShopWindow*：
//   服务端发窗口类型 9（WINDOW_MESSAGETYPE_PETSKILLSHOP）：先来一个 "0|0"（忽略），再来
//     1|饲育员名字|招呼语|技能名|价格|说明|原序号|技能名|价格|说明|原序号|…      （没开 _VERSION_25，每个技能 4 段）
//   客户端回（按钮位填 0）："第几个技能(从1数)|第几只宠物(从1数)|第几格(从1数)|价格"，普通店再附伙伴号、宠物模板、等级和原技能编号
//   学会后服务端发 W/K 状态（宠物的技能和数值）并重新发一遍技能列表；钱不够或格子不对只回一个 P 状态（石币），不说话
// 选的格子里原来有技能的会被换掉（原版也是这样），所以界面上会先问一句。
import { ask } from './windows.ts';
import type { ServerWindow } from '../net/session.ts';
import type { PanelMember } from './panels.ts';
import type { StatusStore } from '../net/status.ts';

export const WIN_PETSKILLSHOP = 9;
interface ShopSkill { no: number; name: string; price: number; memo: string }

export class PetSkillShopUI {
  private box: HTMLDivElement;
  private win: ServerWindow | null = null;
  members: () => PanelMember[] = () => [];
  statusOf: (id: string) => StatusStore | null = () => null;
  private owner = 'self';
  private partyShop = false;
  private ownerName() { return this.owner === 'self' ? '自己' : this.members().find(m => m.id === this.owner)?.name ?? '伙伴'; }
  private target() {
    if (this.owner === 'self') return this.s;
    return this.partyShop && this.members().some(m => m.id === this.owner && m.inParty) ? this.statusOf(this.owner) : null;
  }
  private npc = '';
  private greet = '';
  private skills: ShopSkill[] = [];
  private step: 'skill' | 'pet' | 'slot' = 'skill';
  private pick: { skill?: ShopSkill; pet?: number } = {};
  private note = '';
  /** 发出学技能请求后，等服务端的 W 状态来确认 */
  private waiting: { pet: number; slot: number; name: string; gold: number } | null = null;
  onReply: (w: ServerWindow, select: number, data: string) => void = () => {};
  onOpenChange: (open: boolean) => void = () => {};
  private s: StatusStore;

  constructor(host: HTMLElement, status: StatusStore) {
    this.s = status;
    this.box = document.createElement('div');
    this.box.id = 'petSkillShop';
    this.box.className = 'panel';
    this.box.hidden = true;
    host.appendChild(this.box);
  }

  get isOpen() { return !!this.win; }

  /** DialogUI.special 用：是技能店窗口就接手 */
  handle(w: ServerWindow): boolean {
    if (w.type !== WIN_PETSKILLSHOP) return false;
    const p = w.text.split('|');
    if (p[0] !== '1') return true;          // 开头那个 "0|0"
    this.npc = p[1] ?? '';
    this.greet = (p[2] ?? '').replace(/\\n/g, '\n');
    this.partyShop = +p[6] > 0;
    this.skills = [];
    for (let i = 3, n = 1; i + 3 <= p.length; i += 4, n++) {
      if (!p[i]) break;
      this.skills.push({ no: +p[i + 3] || n, name: p[i], price: +p[i + 1] || 0, memo: p[i + 2] ?? '' });
    }
    const first = !this.win;
    this.win = w;
    if (first || !this.partyShop) this.owner = 'self';
    if (first) { this.step = 'skill'; this.pick = {}; this.note = ''; }
    this.render();
    this.box.hidden = false;
    if (first) this.onOpenChange(true);
    return true;
  }

  /** 宠物技能（W）或石币（P）变了：看看刚才那次学成没有 */
  onStatus(kind: string, from = 'self') {
    if (!this.win) return;
    const w = this.waiting;
    if (!w) {
      if (from === this.owner && (kind === 'W' || kind === 'K') && this.step !== 'skill') this.render();
      return;
    }
    const target = this.target();
    const got = target?.petSkills[w.pet]?.find(k => k.slot === w.slot);
    if (from === this.owner && kind === 'W' && got?.name === w.name) {
      this.note = `✓ ${this.ownerName()}的${this.petName(w.pet)}学会了「${w.name}」（第 ${w.slot + 1} 格）。`;
      this.waiting = null; this.step = 'skill'; this.pick = {};
      this.render();
    } else if (from === 'self' && kind === 'P') {
      if (this.s.player.gold !== w.gold) this.render();
      else setTimeout(() => this.finishWait(w, '教学未确认，请检查队伍、宠物技能格和主角石币。'), 800);
    }
  }

  private finishWait(w: typeof this.waiting, note: string) {
    if (!w || this.waiting !== w) return;
    this.waiting = null; this.note = note; this.step = 'pet'; delete this.pick.pet; this.render();
  }

  private send(skill: ShopSkill, pet: number, slot: number, previous: number) {
    if (!this.win || this.waiting) return;
    const target = this.target(), p = target?.pets[pet];
    if (!p || slot >= p.maxSkill || (this.s.player.gold ?? 0) < skill.price ||
        (this.partyShop && p.petId == null) ||
        (target?.petSkills[pet]?.find(k => k.slot === slot)?.id ?? -1) !== previous) {
      this.note = '队伍、宠物或石币有变化，请重新选择。';
      this.step = 'pet'; delete this.pick.pet; this.render(); return;
    }
    const w = this.waiting = { pet, slot, name: skill.name, gold: this.s.player.gold ?? 0 };
    this.note = '教学中…';
    const fields = [skill.no, pet + 1, slot + 1, skill.price];
    if (this.partyShop) fields.push(this.owner === 'self' ? 0 : Number(this.owner.slice(1)), p.petId!, p.level, previous);
    this.onReply(this.win, 0, fields.join('|'));
    setTimeout(() => this.finishWait(w, '未收到教学结果，请先核对宠物技能。'), 5000);
    this.render();
  }

  close() {
    this.win = null; this.waiting = null;
    this.box.hidden = true;
    this.onOpenChange(false);
  }

  private render() {
    const b = this.box;
    b.innerHTML = '';
    const gold = this.s.player?.gold ?? 0;
    const target = this.target();
    const members = this.partyShop ? this.members() : [];
    if (members.length > 1 || this.owner !== 'self') {
      const bar = el('div', 'sk-members', '');
      for (const m of members) {
        const active = m.id === this.owner;
        const tab = button('', () => {
          if (this.waiting || active) return;
          this.owner = m.id; this.note = ''; delete this.pick.pet;
          if (this.step === 'slot') this.step = 'pet';
          this.render();
        });
        tab.className = 'sk-member noskin' + (active ? ' on' : '') + (!m.inParty ? ' away' : '');
        tab.disabled = !m.inParty || !!this.waiting;
        tab.append(el('b', '', m.id === 'self' ? '自己' : m.name), el('span', '', m.inParty ? 'Lv' + m.level : '离队'));
        bar.append(tab);
      }
      b.append(bar);
    }
    b.append(el('div', 'title', '宠物技能店'), el('div', 'sk-who', this.npc || '饲育员'));
    // 说明、步骤、结果放在列表下面那一格（原版 26139 的下半格），列表在中间
    const info = el('div', 'sk-info', '');
    if (this.greet) info.append(el('div', 'note', this.greet));
    const crumbs = el('div', 'crumbs', '');
    const sk = this.pick.skill, petNo = this.pick.pet;
    crumbs.textContent = `① 选技能${sk ? '：' + sk.name : ''}　② ${this.ownerName()}的宠物${petNo != null ? '：' + this.petName(petNo) : ''}　③ 选格子　　主角石币 ${gold}`;
    info.append(crumbs);
    const list = el('div', 'list', '');
    b.append(list);
    if (this.step === 'skill') {
      for (const k of this.skills) {
        const row = el('div', 'good', '');
        const name = el('span', 'gname', k.name); name.title = k.memo;
        const memo = el('span', 'memo', k.memo);
        const price = el('span', 'price', `${k.price} 石币`);
        const go = button('教这个', () => { this.pick = { skill: k }; this.step = 'pet'; this.note = ''; this.render(); });
        if (k.price > gold) { go.disabled = true; go.title = '石币不够'; price.classList.add('poor'); }
        row.append(name, memo, price, go);
        list.append(row);
      }
    } else if (this.step === 'pet') {
      const pets = (target?.pets ?? []).map((p, i) => ({ p, i })).filter((x) => x.p);
      if (!pets.length) list.append(el('div', 'memo', target ? '身上没有宠物。' : '伙伴已离队，请重新选择。'));
      for (const { p, i } of pets) {
        const skills = (target?.petSkills[i] ?? []).filter((k) => k.name);
        const row = el('div', 'good', '');
        row.append(el('span', 'gname', `${p!.freeName || p!.name} Lv${p!.level}`),
          el('span', 'memo', `技能 ${skills.length}/${p!.maxSkill || 0}：${skills.map((k) => k.name).join('、') || '无'}`),
          button('选它', () => { this.pick.pet = i; this.step = 'slot'; this.render(); }));
        list.append(row);
      }
    } else if (this.step === 'slot' && sk && petNo != null) {
      const p = target?.pets[petNo];
      const max = p?.maxSkill || 0;
      const skills = target?.petSkills[petNo] ?? [];
      if (!max) list.append(el('div', 'memo', '这只宠物没有技能格。'));
      for (let slot = 0; slot < max; slot++) {
        const cur = skills.find((k) => k.slot === slot && k.name);
        const row = el('div', 'good', '');
        row.append(el('span', 'gname', `第 ${slot + 1} 格`), el('span', 'memo', cur ? `现在是「${cur.name}」` : '空'));
        const same = cur?.name === sk.name;
        const go = button('选它', () => {
          if (!cur) { this.send(sk, petNo, slot, -1); return; }
          const win = this.win, owner = this.owner;
          void ask(`主角支付 ${sk.price} 石币，${this.ownerName()}的${this.petName(petNo)}第 ${slot + 1} 格「${cur.name}」会被换成「${sk.name}」，原来的技能就没了。确定吗？`).then((y) => { if (y && win === this.win && owner === this.owner && this.pick.skill === sk &&
            this.pick.pet === petNo && this.target()?.pets[petNo] === p) this.send(sk, petNo, slot, cur.id); });
        });
        if (same || this.waiting) go.disabled = true;
        row.append(go);
        list.append(row);
      }
    }
    if (this.note) info.append(el('div', 'note' + (this.note.startsWith('✓') ? ' ok' : ''), this.note));
    b.append(info);
    const btns = el('div', 'buttons', '');
    if (!this.waiting && this.step !== 'skill') btns.append(button('上一步', () => { this.step = this.step === 'slot' ? 'pet' : 'skill'; this.render(); }));
    btns.append(button('离开', () => this.close()));
    b.append(btns);
  }

  private petName(i: number) { const p = this.target()?.pets[i]; return p ? (p.freeName || p.name) : ''; }
}

function el(tag: string, cls: string, text: string): HTMLElement {
  const e = document.createElement(tag); e.className = cls; e.textContent = text; return e;
}
function button(t: string, f: () => void): HTMLButtonElement {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', f); return b;
}
