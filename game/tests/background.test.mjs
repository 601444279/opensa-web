import test from 'node:test';
import assert from 'node:assert/strict';
import { backgroundClock } from '../src/background.ts';

globalThis.location = { port: '5280' };
globalThis.window = { setInterval };
const { World } = await import('../src/world/world.ts');

test('战后即使路径已清空也会恢复导航，前台和退出后丢弃旧脉冲', () => {
  globalThis.document = new EventTarget();
  let worker, ticks = 0;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage() {}
    terminate() { this.closed = true; }
  };
  const world = Object.assign(Object.create(World.prototype), {
    self: {}, path: [], nav: { floor: 31802 }, frozen: true, tick() { ticks++; },
  });
  const stop = backgroundClock(dt => world.backgroundStep(dt));
  const hide = hidden => {
    document.hidden = hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  try {
    hide(true);
    const first = worker;
    first.onmessage();
    assert.equal(ticks, 0);
    world.frozen = false;
    first.onmessage();
    assert.equal(ticks, 1);
    hide(false);
    assert.ok(first.closed);
    hide(true);
    first.onmessage();
    worker.onmessage();
    assert.equal(ticks, 2);
  } finally { stop(); }
  worker.onmessage();
  assert.equal(ticks, 2);
});
