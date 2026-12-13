// 客户端报错收集（M4-7 起）：页面出了脚本错误，只写进浏览器控制台（console.error，前缀 [石器]），
// 玩家看不到。原版没有报错角标，老板定了去掉（2026-12-09）。查问题：开发者工具的控制台，或 window.__errors（最近 30 条）。
// 要最先 import（main.ts 第一行），后面模块加载时出的错也能收到。
interface ErrItem { at: string; text: string; where: string }
const items: ErrItem[] = [];

/** 记一条错误（也给别的模块用：比如服务端发来看不懂的东西） */
export function reportError(text: string, where = '') {
  const at = new Date().toTimeString().slice(0, 8);
  const last = items[items.length - 1];
  if (last && last.text === text && last.where === where) { last.at = at + ' (重复)'; return; }
  items.push({ at, text, where });
  if (items.length > 30) items.splice(0, items.length - 30);
  console.error(`[石器] ${text}${where ? ' @ ' + where : ''}`);
}

function shortStack(err: unknown): string {
  const st = (err as Error)?.stack ?? '';
  const line = st.split('\n').find((l) => /\/src\//.test(l)) ?? st.split('\n')[1] ?? '';
  return line.trim().replace(/^at /, '').replace(location.origin, '').replace(/\?[^:)\s]*/, '');   // 去掉网址参数（?auto 登录时里面有密码）
}

window.addEventListener('error', (e) => {
  // 图片、音频加载失败也会冒泡到这里（e.target 是元素），那种不算脚本错误
  if (e.target && e.target !== window) return;
  reportError(e.message || String(e.error), e.filename ? `${e.filename.replace(location.origin, '').split('?')[0]}:${e.lineno}` : shortStack(e.error));
}, true);
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  reportError('（异步）' + ((r as Error)?.message ?? String(r)), shortStack(r));
});
(window as unknown as { __errors: ErrItem[]; __reportError: typeof reportError }).__errors = items;
(window as unknown as { __reportError: typeof reportError }).__reportError = reportError;
