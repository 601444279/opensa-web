// Esc 统一管（12-11 老板：任务窗按 Esc 关不掉）。
// 原版 menu.cpp：开着菜单窗（MenuToggleFlag）或战斗结算时按 ESC 全关；什么都没开时 ESC 开关系统窗；正在打字（GetImeString）时不管。
// 我们：按下 Esc 关“最后打开的那个窗”；它要是原版菜单窗（人物/宠物/道具/地图/邮件/相簿/系统/结算），就跟原版一样把开着的原版菜单窗一起关。
// 各窗原来自己的 Esc 处理（NPC 对话按“取消”、职业窗先关确认框……）照旧，只是由这里挑一个来调，别的不再跟着一起响。

export interface EscEntry {
  name: string;
  isOpen: () => boolean;
  /** 按 Esc 时做什么（关窗，或者该窗原有的 Esc 行为） */
  esc: () => void;
  /** 原版的菜单窗：原版 Esc 一起关 */
  menu?: boolean;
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

export function escRegister(...es: EscEntry[]) { list.push(...es); }
export function escIdle(fn: () => void) { idle = fn; }
/** 现在开着的窗，最后打开的在前（调试用） */
export function escOpen() { tick(); return list.filter((e) => e.isOpen()).sort((a, b) => (openedAt.get(b) ?? 0) - (openedAt.get(a) ?? 0)).map((e) => e.name); }

export function escInstall() {
  setInterval(tick, 150);
  // 捕获阶段、最先装：挑中一个处理完就拦住，各窗自己的 Esc 监听不再响
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    const t = ev.target as HTMLElement;
    // 正在打字（聊天框、建角色的输入框……）：不管，交给输入框自己（原版打字时 ESC 也不关窗）
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    tick();
    const open = list.filter((e) => e.isOpen());
    if (!open.length) { idle(); return; }
    const top = open.reduce((a, b) => ((openedAt.get(b) ?? 0) > (openedAt.get(a) ?? 0) ? b : a));
    if (top.menu) { for (const e of open) if (e.menu) e.esc(); }
    else top.esc();
    tick();
  }, true);
}
