// 每次 Esc 只退一层，确认框优先，空闲时沿用原版系统菜单。
export interface EscEntry {
  name: string;
  isOpen: () => boolean;
  /** 按 Esc 时做什么（关窗，或者该窗原有的 Esc 行为） */
  esc: () => void;
}

const list: EscEntry[] = [];
const openedAt = new Map<EscEntry, number>();
let seq = 0;
/** 什么窗都没开时按 Esc（原版：开系统窗） */
let idle: () => void = () => {};

/** 记一下谁是刚打开的（不改各窗的代码，隔一小会儿看一眼谁从关变开） */
function tick() {
  for (const e of list) {
    const o = e.isOpen();
    if (o && !openedAt.has(e)) openedAt.set(e, ++seq);
    else if (!o) openedAt.delete(e);
  }
}

// 每次重新登录都绑定当前会话，避免旧窗口继续响应。
export function escRegister(...es: EscEntry[]) {
  list.splice(0, list.length, ...es);
  openedAt.clear();
}
export function escIdle(fn: () => void) { idle = fn; }
/** 现在开着的窗，最后打开的在前（调试用） */
export function escOpen() { tick(); return list.filter((e) => e.isOpen()).sort((a, b) => (openedAt.get(b) ?? 0) - (openedAt.get(a) ?? 0)).map((e) => e.name); }

export function escInstall() {
  // 两次快速点击也能区分先后，异步弹出的窗口由定时检查补记。
  window.addEventListener('pointerdown', tick, true);
  setInterval(tick, 150);
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.isComposing || ev.keyCode === 229) return;
    const t = ev.target;
    if (t instanceof Element && t.closest('#login, #charScreen')) return;
    // 地图搜索有文字时先交给搜索框清空，下一次再关闭地图。
    if (t instanceof HTMLInputElement && t.closest('#bigmap') && t.value && !ev.repeat) return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    if (ev.repeat) return;
    const popup = Array.from(document.querySelectorAll<HTMLElement>('[data-popup], [data-cancel]'))
      .filter(el => el.getClientRects().length).pop();
    if (popup) {
      if (popup.hasAttribute('data-cancel')) popup.click();
      else popup.dispatchEvent(new Event('dismiss'));
      return;
    }
    if (t instanceof HTMLElement && t.closest('#chat')) { t.blur(); return; }
    tick();
    const open = list.filter(e => openedAt.has(e));
    if (!open.length) { idle(); return; }
    const top = open.reduce((a, b) => openedAt.get(b)! > openedAt.get(a)! ? b : a);
    top.esc();
    tick();
  }, true);
}
