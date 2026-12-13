// 聊天栏：上面是最近的消息（原版那样直接写在地图上），下面是石框里的输入框，回车发送。
import type { ChatLine } from '../net/session.ts';

// 原版的文字颜色编号（server/gmsv/include/char.h 的 CHAR_COLOR*），只取常用几个
const COLORS = ['#ffffff', '#7fd4ff', '#ff9aff', '#8aa0ff', '#ffe066', '#7fff7f', '#ff6a6a', '#c0c0c0', '#5ac8ff', '#58ff9a'];

export class ChatUI {
  private log: HTMLDivElement;
  private input: HTMLInputElement;
  onSend: (text: string) => void = () => {};

  constructor(host: HTMLElement) {
    const box = document.createElement('div');
    box.id = 'chat';
    box.hidden = true;
    this.log = document.createElement('div');
    this.log.className = 'log';
    this.input = document.createElement('input');
    this.input.placeholder = '回车说话';
    this.input.maxLength = 60;
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && this.input.value.trim()) { this.onSend(this.input.value.trim()); this.input.value = ''; }
    });
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.append(this.input);
    box.append(this.log, bar);
    this.log.addEventListener('scroll', () => { this.pinned = this.log.scrollTop + this.log.clientHeight >= this.log.scrollHeight - 4; });
    new ResizeObserver(() => this.toBottom()).observe(this.log);
    host.appendChild(box);
  }

  show() { (this.log.parentElement as HTMLElement).hidden = false; }
  /** 左上“聊天”钮：光标放进输入框 */
  focus() { this.input.focus(); }

  add(c: ChatLine | string) {
    const line = typeof c === 'string' ? { text: c, color: 7, channel: '' } : c;
    const div = document.createElement('div');
    div.textContent = line.text;
    div.style.color = COLORS[line.color] ?? '#ffffff';
    this.log.appendChild(div);
    while (this.log.children.length > 80) this.log.firstChild!.remove();
    this.toBottom();
  }
  /** 滚到最下面。排版（换行、字号随窗口变）会在这一帧之后才定，下一帧再滚一次，
   *  不然最后一行露一半在输入框后面（12-11 老板截图“耐久力回复15”被挡）。
   *  用户自己往上翻着看的时候不打扰 */
  private pinned = true;
  private toBottom() {
    if (!this.pinned) return;
    this.log.scrollTop = this.log.scrollHeight;
    requestAnimationFrame(() => { this.log.scrollTop = this.log.scrollHeight; });
  }
}
