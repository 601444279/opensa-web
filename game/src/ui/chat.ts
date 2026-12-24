// 聊天栏：上面是最近的消息（原版那样直接写在地图上），下面是石框里的输入框，回车发送。
import type { ChatLine } from '../net/session.ts';
import { skey } from '../store.ts';

// 原版的文字颜色编号（server/gmsv/include/char.h 的 CHAR_COLOR*），只取常用几个
const COLORS = ['#ffffff', '#7fd4ff', '#ff9aff', '#8aa0ff', '#ffe066', '#7fff7f', '#ff6a6a', '#c0c0c0', '#5ac8ff', '#58ff9a'];

export const FONT_SCALES = [1, 1.15, 1.3, 1.5] as const;
export type FontScale = (typeof FONT_SCALES)[number];
export type FontTarget = 'chat' | 'system';

const FONT_KEYS: Record<FontTarget, string> = {
  chat: 'sa.fontScale.chat',
  system: 'sa.fontScale.system',
};
const FONT_VARS: Record<FontTarget, string> = {
  chat: '--chat-fs-scale',
  system: '--sys-fs-scale',
};

export function normalizeFontScale(v: unknown): FontScale {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return (FONT_SCALES as readonly number[]).includes(n) ? (n as FontScale) : 1;
}

function readSavedScale(target: FontTarget): FontScale {
  try { return normalizeFontScale(localStorage.getItem(skey(FONT_KEYS[target]))); } catch { return 1; }
}

function writeSavedScale(target: FontTarget, scale: FontScale) {
  try { localStorage.setItem(skey(FONT_KEYS[target]), String(scale)); } catch { /* 无痕模式只记本次会话 */ }
}

function applyScaleToDom(target: FontTarget, scale: FontScale, root?: HTMLElement | null) {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el?.style) return;
  if (scale === 1) el.style.removeProperty(FONT_VARS[target]);
  else el.style.setProperty(FONT_VARS[target], String(scale));
}

const scales: Record<FontTarget, FontScale> = {
  chat: readSavedScale('chat'),
  system: readSavedScale('system'),
};
const listeners = new Set<(target: FontTarget, scale: FontScale) => void>();

export const fontScale = {
  get(target: FontTarget): FontScale { return scales[target]; },
  label(scale: FontScale): string { return `${Math.round(scale * 100)}%`; },
  apply(root?: HTMLElement | null) {
    applyScaleToDom('chat', scales.chat, root);
    applyScaleToDom('system', scales.system, root);
  },
  reload(root?: HTMLElement | null) {
    scales.chat = readSavedScale('chat');
    scales.system = readSavedScale('system');
    fontScale.apply(root);
  },
  set(target: FontTarget, value: number, root?: HTMLElement | null): boolean {
    if (!(FONT_SCALES as readonly number[]).includes(value)) return false;
    const next = value as FontScale;
    const changed = scales[target] !== next;
    scales[target] = next;
    writeSavedScale(target, next);
    applyScaleToDom(target, next, root);
    if (changed) for (const fn of listeners) fn(target, next);
    return true;
  },
  step(target: FontTarget, delta: -1 | 1, root?: HTMLElement | null): boolean {
    const idx = FONT_SCALES.indexOf(scales[target]);
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= FONT_SCALES.length) return false;
    return fontScale.set(target, FONT_SCALES[nextIdx], root);
  },
  reset(root?: HTMLElement | null): boolean {
    if (scales.chat === 1 && scales.system === 1) return false;
    fontScale.set('chat', 1, root);
    fontScale.set('system', 1, root);
    return true;
  },
  onChange(fn: (target: FontTarget, scale: FontScale) => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};

export class ChatUI {
  private log: HTMLDivElement;
  private input: HTMLInputElement;
  onSend: (text: string) => void = () => {};

  constructor(host: HTMLElement) {
    fontScale.reload();
    const box = document.createElement('div');
    box.id = 'chat';
    box.hidden = true;
    this.log = document.createElement('div');
    this.log.className = 'log';
    this.input = document.createElement('input');
    // 手机（12-17）：没有实体键盘，提示改成“点这里说话”；软键盘右下角显示“发送”，发完收起键盘
    const touch = matchMedia('(pointer: coarse)').matches;
    this.input.placeholder = touch ? '点这里说话' : '回车说话';
    this.input.enterKeyHint = 'send';
    this.input.maxLength = 60;
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229 || e.repeat) return;
      if (e.key === 'Enter' && !this.input.value.trim()) { this.input.blur(); return; }
      if (e.key === 'Enter' && this.input.value.trim()) { this.onSend(this.input.value.trim()); this.input.value = ''; if (touch) this.input.blur(); }
    });
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.append(this.input);
    bar.addEventListener('pointerdown', (e) => { if (e.target === bar) { e.preventDefault(); this.input.focus(); } });   // 输入框才 14 高，点到边框也算（手机）
    box.append(this.log, bar);
    this.log.addEventListener('scroll', () => { this.pinned = this.log.scrollTop + this.log.clientHeight >= this.log.scrollHeight - 4; });
    new ResizeObserver(() => this.toBottom()).observe(this.log);
    fontScale.onChange((target) => { if (target === 'chat') this.toBottom(); });
    host.appendChild(box);
  }

  show() { (this.log.parentElement as HTMLElement).hidden = false; }
  /** 左上“聊天”钮：光标放进输入框 */
  focus() { this.input.focus(); }

  add(c: ChatLine | string, guide?: () => void) {
    const line = typeof c === 'string' ? { text: c, color: 7, channel: '' } : c;
    const div = document.createElement('div');
    div.textContent = line.text;
    div.style.color = COLORS[line.color] ?? '#ffffff';
    if (guide) {
      const button = document.createElement('button');
      button.className = 'noskin';
      button.textContent = '带路';
      button.style.cssText = 'font:inherit;color:#ffe066;text-decoration:underline;background:none;border:0;padding:0 4px;cursor:pointer;text-shadow:inherit';
      button.onclick = guide;
      div.append(button);
    }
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
