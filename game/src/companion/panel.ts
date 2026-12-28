// M9 伙伴的对话框：在村子广场点伙伴时的招募对话、伙伴解锁时的提示（几个伙伴共用一个框）。
// 伙伴的状态、宠物、装备不再单独开窗（12-15 老板：第二版的三页签窗跟我们的界面不搭、操作不方便），
// 改成直接用自己的人物、宠物、道具窗：窗口旁边一列成员牌，点伙伴就换成看伙伴、管伙伴（ui/panels.ts 的 setView）。
import { iconUrl } from '../ui/panels.ts';
import type { CompanionManager } from './manager.ts';
import { PERSONALITIES, tiger, tigerNames } from './types.ts';

export class CompanionUI {
  /** 当前对话的伙伴（几个伙伴共用这一个对话框，点谁就换成谁） */
  mgr: CompanionManager;
  private modal: HTMLDivElement;
  onGuide: (floor: number, x: number, y: number, label: string) => void = () => {};
  /** 招募对话里点“看伙伴”：打开人物窗切到伙伴 */
  onOpenPanels: (id: string) => void = () => {};

  constructor(host: HTMLElement, mgr: CompanionManager) {
    this.mgr = mgr;
    this.modal = document.createElement('div');
    this.modal.id = 'companionDialog';
    this.modal.hidden = true;
    host.appendChild(this.modal);
  }

  get modalOpen() { return !this.modal.hidden; }

  /** 对话框关了（别的伙伴排着的解锁提示这时再弹） */
  onClosed: () => void = () => {};

  closeModal() {
    if (this.modal.hidden) return;
    this.modal.hidden = true;
    this.onClosed();
  }

  /** 弹出伙伴解锁提示（伙伴 1 是恐龙博士的补充，别的伙伴各有一句；不改原版台词，另弹） */
  showDoctorTip(text: string, speaker = '恐龙博士哈鲁', mgr?: CompanionManager) {
    if (mgr) this.mgr = mgr;
    const s = this.mgr.state;
    this.modal.replaceChildren();
    this.modal.append(
      el('div', 'speaker', speaker),
      el('div', 'line', text),
    );
    const bar = el('div', 'buttons');
    const go = el('button', '', `前往${s.home.place}`);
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
  showRecruitDialog(mgr?: CompanionManager) {
    if (mgr) this.mgr = mgr;
    const s = this.mgr.state;
    this.modal.replaceChildren();
    this.modal.append(el('div', 'speaker', s.displayName));

    if (s.joined && s.inParty) {
      this.modal.append(el('div', 'line', '我已经在你的队伍里啦！打开状况、宠物或道具窗，点旁边我的头像，就能看我的状况、宠物和装备。'));
      const bar = el('div', 'buttons');
      const openWin = el('button', '', '人物');
      openWin.onclick = () => { this.closeModal(); this.onOpenPanels(this.mgr.id); };
      const ok = el('button', '', '好的');
      ok.onclick = () => this.closeModal();
      bar.append(openWin, ok);
      this.modal.append(bar);
      this.modal.hidden = false;
      return;
    }

    this.modal.append(
      el('div', 'line', `你好！我叫${s.displayName}。${PERSONALITIES[s.personality].intro}`),
      el('div', 'line', s.idx === 1 ? PERSONALITIES[s.personality].ask : PERSONALITIES[s.personality].askAny),
    );

    if (s.online) {
      const type = tiger(this.mgr.look);
      const line = el('div', 'line', '对应骑宠：' + tigerNames[type]);
      const img = new Image();
      img.style.cssText = 'height:36px;vertical-align:middle;margin-left:6px';
      void iconUrl(100327 + type).then(url => { if (url) { img.src = url; line.append(img); } });
      this.modal.append(line);
    }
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
      if (ok) this.onOpenPanels(this.mgr.id);
    };
    const cancelBtn = el('button', '', '再等等');
    cancelBtn.onclick = () => this.closeModal();
    bar.append(joinBtn, cancelBtn);
    this.modal.append(bar);
    this.modal.hidden = false;
  }

  destroy() {
    this.modal.remove();
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
