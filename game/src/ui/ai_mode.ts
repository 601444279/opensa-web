// 自动战斗开关（原版全局变量 AI）：G 或 PageUp / PageDown 切换，存下来下次登录还在（8.0 客户端反汇编）。
// 画面右下 (540,460) 一直写着现在是“玩家模式”还是“ＡＩ模式”（原版 ime.cpp，白字；8.0 客户端反汇编核对过坐标）。
// 原版只有键盘能切；战斗里另加了一个“ＡＩ”钮（battle.ts），给没有 PageUp/PageDown 键的 Mac 笔记本用。
import { skey } from '../store.ts';

const KEY = 'sa.aiMode';
let on = false;
let el: HTMLDivElement | null = null;
const listeners: (() => void)[] = [];

try { on = localStorage.getItem(skey(KEY)) === '1'; } catch { /* 无痕模式 */ }

// 12-11 老板：界面上不叫“AI”，改叫“自动战斗 / 手动”；这行字能点（自动战斗开着时战斗里不出石板，点这里关）
function paint() { if (el) { el.textContent = on ? '自动战斗' : '手动'; el.classList.toggle('on', on); } }

export const aiMode = {
  get on() { return on; },
  /** 进游戏后调一次：挂上右下角那行字 */
  mount(parent: HTMLElement) {
    if (el) return;
    el = document.createElement('div');
    el.id = 'aiMode';
    el.title = '点一下切换自动战斗 / 手动（G、PageUp/PageDown、右上「動作」面板、战斗石板上的「自动战斗」钮是同一个开关）';
    el.onclick = () => aiMode.set(!on);
    parent.appendChild(el);
    paint();
  },
  set(v: boolean) {
    on = v;
    try { localStorage.setItem(skey(KEY), v ? '1' : '0'); } catch { /* 无痕模式 */ }
    paint();
    for (const f of listeners) f();
  },
  onChange(f: () => void) { listeners.push(f); },
};
