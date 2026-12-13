import { PERSONALITIES } from './types.ts';
// M9 伙伴界面：
// 1. HUD 快捷按钮「伙伴」+ 石框「伙伴」小窗（名字、等级、血、精力、宠物分配占位、离队/去广场找他）；
// 2. 在萨姆吉尔村广场点击伙伴时的专属石框对话（简短自我介绍 + 可选改名 + 邀请入队）；
// 3. 恐龙博士补充提示窗（原版台词不动，另弹）。
import type { CompanionManager } from './manager.ts';
import { claimSlot } from '../ui/skin.ts';

export class CompanionUI {
  private mgr: CompanionManager;
  private btn: HTMLButtonElement;
  private win: HTMLDivElement;
  private modal: HTMLDivElement;
  onGuide: (floor: number, x: number, y: number, label: string) => void = () => {};
  onOpenChange: (open: boolean) => void = () => {};

  constructor(host: HTMLElement, mgr: CompanionManager) {
    this.mgr = mgr;
    // 右上快捷钮（紧挨一键补血钮左边）
    this.btn = document.createElement('button');
    this.btn.id = 'companionQuick';
    this.btn.textContent = '伙伴';
    this.btn.title = '伙伴窗口：查看伙伴状态、离队或去广场找他。';
    this.btn.hidden = true;
    this.btn.onclick = () => this.toggle();
    host.appendChild(this.btn);

    // 伙伴状态小窗
    this.win = document.createElement('div');
    this.win.id = 'companionWin';
    this.win.className = 'panel sk-win';
    this.win.hidden = true;
    host.appendChild(this.win);

    // 伙伴招募对话 / 博士补充提示共用石框弹层
    this.modal = document.createElement('div');
    this.modal.id = 'companionDialog';
    this.modal.hidden = true;
    host.appendChild(this.modal);
  }

  get isOpen() { return !this.win.hidden; }
  get modalOpen() { return !this.modal.hidden; }

  showHudBtn(visible: boolean) {
    this.btn.hidden = !visible;
  }

  toggle() {
    if (this.win.hidden) {
      claimSlot('left', this.win, () => { this.close(); });
      this.win.hidden = false;
      this.render();
      this.onOpenChange(true);
    } else {
      this.close();
    }
  }

  close() {
    if (this.win.hidden) return;
    this.win.hidden = true;
    this.onOpenChange(false);
  }

  closeModal() {
    if (this.modal.hidden) return;
    this.modal.hidden = true;
  }

  /** 刷新按钮和伙伴小窗 */
  render() {
    const s = this.mgr.state;
    // 解锁或已入队后显示右上「伙伴」快捷钮
    this.btn.hidden = !(s.unlocked || s.joined);
    this.btn.classList.toggle('hot', s.joined && s.inParty);
    if (this.win.hidden) return;

    this.win.replaceChildren();
    const head = el('div', 'cp-head');
    head.append(el('span', 'cp-title', '伙伴'));
    const xBtn = el('button', 'cp-x noskin', '关闭');
    xBtn.onclick = () => this.close();
    head.append(xBtn);
    this.win.append(head);

    const card = el('div', 'cp-card');
    const top = el('div', 'cp-row');
    top.append(
      el('b', 'cp-name', s.displayName),
      el('span', 'cp-lv', `Lv.${s.level}`),
      el('span', 'cp-tag' + (s.inParty ? ' on' : ''), s.inParty ? '在队中' : s.joined ? '回队中' : s.online ? '广场等待' : '未上线'),
    );
    card.append(top);

    const hpPct = s.maxHp > 0 ? Math.min(100, Math.round((s.hp / s.maxHp) * 100)) : 0;
    const mpPct = s.maxMp > 0 ? Math.min(100, Math.round((s.mp / s.maxMp) * 100)) : 0;
    card.append(
      barRow('血量', `${s.hp} / ${s.maxHp}`, hpPct, 'hp'),
      barRow('精力', `${s.mp} / ${s.maxMp}`, mpPct, 'mp'),
    );

    const petHint = el('div', 'cp-pet', '宠物分配：下一版');
    card.append(petHint);

    const acts = el('div', 'cp-acts');
    if (s.joined || s.inParty) {
      const leaveBtn = el('button', 'cp-btn danger noskin', s.busy ? '处理中…' : '离队');
      leaveBtn.disabled = s.busy || s.inBattle;
      if (s.inBattle) leaveBtn.title = '战斗中不能离队';
      leaveBtn.onclick = () => void this.mgr.leave();
      acts.append(leaveBtn);
    } else {
      const goBtn = el('button', 'cp-btn noskin', '去萨姆吉尔广场找他');
      goBtn.onclick = () => {
        this.close();
        this.onGuide(s.home.floor, s.home.x, s.home.y, `${s.displayName}（${s.home.place}）`);
      };
      acts.append(goBtn);
    }
    card.append(acts);
    this.win.append(card);
  }

  /** 弹出博士补充提示（不改原版台词，另弹） */
  showDoctorTip(text: string) {
    const s = this.mgr.state;
    this.modal.replaceChildren();
    this.modal.append(
      el('div', 'speaker', '恐龙博士哈鲁'),
      el('div', 'line', text),
    );
    const bar = el('div', 'buttons');
    const go = el('button', '', '前往萨姆吉尔村广场');
    go.onclick = () => {
      this.closeModal();
      this.onGuide(s.home.floor, s.home.x, s.home.y, `${s.displayName}（${s.home.place}）`);
    };
    const ok = el('button', '', '知道了');
    ok.onclick = () => this.closeModal();
    bar.append(go, ok);
    this.modal.append(bar);
    this.modal.hidden = false;
  }

  /** 在广场点击伙伴弹出的对话与招募窗 */
  showRecruitDialog() {
    const s = this.mgr.state;
    this.modal.replaceChildren();
    this.modal.append(el('div', 'speaker', s.displayName));

    if (s.joined && s.inParty) {
      this.modal.append(el('div', 'line', '我已经在你的队伍里啦！随时可以在右上角「伙伴」窗口查看我的状态。'));
      const bar = el('div', 'buttons');
      const openWin = el('button', '', '打开伙伴窗口');
      openWin.onclick = () => { this.closeModal(); if (!this.isOpen) this.toggle(); };
      const ok = el('button', '', '好的');
      ok.onclick = () => this.closeModal();
      bar.append(openWin, ok);
      this.modal.append(bar);
      this.modal.hidden = false;
      return;
    }

    this.modal.append(
      el('div', 'line', `你好！我叫${s.displayName}。${PERSONALITIES[s.personality].intro}`),
      el('div', 'line', PERSONALITIES[s.personality].ask),
    );

    const renameRow = el('div', 'cp-rename');
    const lbl = el('label', '', '给他改名（可选）：');
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 6;
    input.placeholder = s.displayName;
    input.value = s.displayName;
    renameRow.append(lbl, input);
    this.modal.append(renameRow);

    const bar = el('div', 'buttons');
    const joinBtn = el('button', '', '邀请入队');
    joinBtn.onclick = async () => {
      joinBtn.disabled = true;
      joinBtn.textContent = '入队中…';
      const typed = input.value.trim();
      const ok = await this.mgr.recruit(typed && typed !== s.displayName ? typed : undefined);
      this.closeModal();
      if (ok && !this.isOpen) this.toggle();
    };
    const cancelBtn = el('button', '', '再等等');
    cancelBtn.onclick = () => this.closeModal();
    bar.append(joinBtn, cancelBtn);
    this.modal.append(bar);
    this.modal.hidden = false;
  }

  destroy() {
    this.btn.remove();
    this.win.remove();
    this.modal.remove();
  }
}

function barRow(label: string, val: string, pct: number, cls: string): HTMLDivElement {
  const row = el('div', 'cp-bar-row');
  row.append(el('span', 'cp-bar-k', label));
  const track = el('div', 'cp-bar-track');
  const fill = el('div', `cp-bar-fill ${cls}`);
  fill.style.width = `${pct}%`;
  track.append(fill);
  row.append(track, el('span', 'cp-bar-v', val));
  return row;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
