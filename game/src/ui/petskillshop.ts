// 宠物技能店（M4-4）：饲育员教宠物技能。临时界面，正式界面以后由设计岗位做。
// 协议照服务端 npc/npc_petskillshop.c 和原版客户端 system/login.cpp 的 skillShopWindow*：
//   服务端发窗口类型 9（WINDOW_MESSAGETYPE_PETSKILLSHOP）：先来一个 "0|0"（忽略），再来
//     1|饲育员名字|招呼语|技能名|价格|说明|0|技能名|价格|说明|0|…      （没开 _VERSION_25，每个技能 4 段）
//   客户端回（按钮位填 0）："第几个技能(从1数)|第几只宠物(从1数)|第几格(从1数)|价格"，原版先转义再发
//   学会后服务端发 W/K 状态（宠物的技能和数值）并重新发一遍技能列表；钱不够或格子不对只回一个 P 状态（石币），不说话
// 选的格子里原来有技能的会被换掉（原版也是这样），所以界面上会先问一句。
import { ask } from './windows.ts';
import type { ServerWindow } from '../net/session.ts';
import type { StatusStore } from '../net/status.ts';

export const WIN_PETSKILLSHOP = 9;
interface ShopSkill { no: number; name: string; price: number; memo: string }

export class PetSkillShopUI {
  private box: HTMLDivElement;
  private win: ServerWindow | null = null;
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
    this.skills = [];
    for (let i = 3, n = 1; i + 3 <= p.length; i += 4, n++) {
      if (!p[i]) break;
      this.skills.push({ no: n, name: p[i], price: +p[i + 1] || 0, memo: p[i + 2] ?? '' });
    }
    const first = !this.win;
    this.win = w;
    if (first) { this.step = 'skill'; this.pick = {}; this.note = ''; }
    this.render();
    this.box.hidden = false;
    if (first) this.onOpenChange(true);
    return true;
  }

  /** 宠物技能（W）或石币（P）变了：看看刚才那次学成没有 */
  onStatus(kind: string) {
    if (!this.waiting || !this.win) return;
    const w = this.waiting;
    const got = (this.s.petSkills[w.pet] ?? []).find((k) => k.slot === w.slot);
    if (kind === 'W' && got && got.name === w.name) {
      const pet = this.s.pets[w.pet];
      this.note = `✓ ${pet?.freeName || pet?.name || '宠物'} 学会了「${w.name}」（第 ${w.slot + 1} 格）。`;
      this.waiting = null; this.step = 'skill'; this.pick = {};
      this.render();
    } else if (kind === 'P' && (this.s.player?.gold ?? 0) === w.gold) {
      // 只回了石币、钱没少：服务端拒绝了（钱不够、在战斗里、格子不对）
      setTimeout(() => {
        if (this.waiting !== w) return;
        this.note = '饲育员没教：可能是石币不够，或者这只宠物没有这个格子。';
        this.waiting = null; this.render();
      }, 600);
    }
  }

  private send(skill: ShopSkill, pet: number, slot: number) {
    if (!this.win) return;
    this.waiting = { pet, slot, name: skill.name, gold: this.s.player?.gold ?? 0 };
    this.note = '教学中…';
    this.onReply(this.win, 0, `${skill.no}|${pet + 1}|${slot + 1}|${skill.price}`);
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
    b.append(el('div', 'title', '宠物技能店'), el('div', 'sk-who', this.npc || '饲育员'));
    // 说明、步骤、结果放在列表下面那一格（原版 26139 的下半格），列表在中间
    const info = el('div', 'sk-info', '');
    if (this.greet) info.append(el('div', 'note', this.greet));
    const crumbs = el('div', 'crumbs', '');
    const sk = this.pick.skill, petNo = this.pick.pet;
    crumbs.textContent = `① 选技能${sk ? '：' + sk.name : ''}　② 选宠物${petNo != null ? '：' + this.petName(petNo) : ''}　③ 选格子　　身上石币 ${gold}`;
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
      const pets = this.s.pets.map((p, i) => ({ p, i })).filter((x) => x.p);
      if (!pets.length) list.append(el('div', 'memo', '身上没有宠物。'));
      for (const { p, i } of pets) {
        const skills = (this.s.petSkills[i] ?? []).filter((k) => k.name);
        const row = el('div', 'good', '');
        row.append(el('span', 'gname', `${p!.freeName || p!.name} Lv${p!.level}`),
          el('span', 'memo', `技能 ${skills.length}/${p!.maxSkill || 0}：${skills.map((k) => k.name).join('、') || '无'}`),
          button('选它', () => { this.pick.pet = i; this.step = 'slot'; this.render(); }));
        list.append(row);
      }
    } else if (this.step === 'slot' && sk && petNo != null) {
      const p = this.s.pets[petNo];
      const max = p?.maxSkill || 0;
      const skills = this.s.petSkills[petNo] ?? [];
      if (!max) list.append(el('div', 'memo', '这只宠物没有技能格。'));
      for (let slot = 0; slot < max; slot++) {
        const cur = skills.find((k) => k.slot === slot && k.name);
        const row = el('div', 'good', '');
        row.append(el('span', 'gname', `第 ${slot + 1} 格`), el('span', 'memo', cur ? `现在是「${cur.name}」` : '空'));
        const same = cur?.name === sk.name;
        const go = button('选它', () => {
          if (!cur) { this.send(sk, petNo, slot); return; }
          void ask(`「${cur.name}」会被换成「${sk.name}」，原来的技能就没了。确定吗？`).then((y) => { if (y) this.send(sk, petNo, slot); });
        });
        if (same || this.waiting) go.disabled = true;
        row.append(go);
        list.append(row);
      }
    }
    if (this.note) info.append(el('div', 'note' + (this.note.startsWith('✓') ? ' ok' : ''), this.note));
    b.append(info);
    const btns = el('div', 'buttons', '');
    if (this.step !== 'skill') btns.append(button('上一步', () => { this.step = this.step === 'slot' ? 'pet' : 'skill'; this.render(); }));
    btns.append(button('离开', () => this.close()));
    b.append(btns);
  }

  private petName(i: number) { const p = this.s.pets[i]; return p ? (p.freeName || p.name) : ''; }
}

function el(tag: string, cls: string, text: string): HTMLElement {
  const e = document.createElement(tag); e.className = cls; e.textContent = text; return e;
}
function button(t: string, f: () => void): HTMLButtonElement {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', f); return b;
}
