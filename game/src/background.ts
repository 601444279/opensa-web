// 隐藏时 rAF 会停。只允许一个未处理的脉冲，恢复后不补发积压的移动指令。
export function backgroundClock(step: (elapsed: number) => void) {
  let worker: Worker | undefined;
  let timer = 0;
  let last = 0;
  function pulse() {
    if (!document.hidden) return;
    const now = performance.now();
    const elapsed = now - last;
    last = now;
    step(Math.min(250, elapsed));
  }
  function stop() {
    worker?.terminate();
    worker = undefined;
    clearInterval(timer);
    timer = 0;
  }
  function fallback() {
    stop();
    if (document.hidden) timer = window.setInterval(pulse, 50);
  }
  function sync() {
    stop();
    if (!document.hidden) return;
    last = performance.now();
    try {
      const clock = new Worker(new URL('./background.worker.ts', import.meta.url), { type: 'module' });
      worker = clock;
      // 有些浏览器会延迟启动或挂起 Worker，页面计时器仍可用时接手。
      timer = window.setInterval(() => { if (performance.now() - last >= 300) pulse(); }, 300);
      clock.onmessage = () => {
        if (clock !== worker) return;
        try { pulse(); } finally { if (clock === worker) clock.postMessage(0); }
      };
      clock.onerror = () => { if (clock === worker) fallback(); };
      clock.postMessage(0);
    } catch { fallback(); }
  }
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => {
    document.removeEventListener('visibilitychange', sync);
    stop();
  };
}
