import assert from 'node:assert/strict';
import test from 'node:test';
import { Session } from '../src/net/session.ts';

globalThis.window = {};
globalThis.location = { port: '5180' };
const { Hud } = await import('../src/ui/hud.ts');

test('任务回包校准昼夜钟，与夕姬任务的服务端夜间起止时间一致，下一轮继续走', t => {
  let now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  const hud = Object.create(Hud.prototype);
  hud.clockImgs = [{ src: '', style: {} }, { src: '', style: {} }];
  hud.clockMenu = { open: false };
  hud.clockHit = { dataset: {} };
  const session = new Session({ onGameTime: (seconds, canSet) => hud.syncClock(seconds, canSet) });
  const clock = () => hud.clockImgs.map(i => i.src);
  const sun = ['/api/ui/26117.png', '/api/ui/26118.png'];
  const moon = ['/api/ui/26119.png', '/api/ui/26120.png'];
  session.onTalk(-1, 'P|@QS e=0 n=0 x=100 t=1582', 0);
  assert.deepEqual(clock(), sun);
  for (const [second, image] of [[1583, sun], [1587, sun], [1588, moon], [3696, moon], [3697, sun], [3701, sun], [5400, sun], [6988, moon]]) {
    now = 1800000000000 + (second - 1582) * 1000;
    hud.drawClock();
    assert.deepEqual(clock(), image);
  }
  assert.equal(hud.clockHit.dataset.allowed, 'false');
  session.onTalk(-1, 'P|@QS e=0 n=0 x=100 t=500 g=1', 0);
  assert.equal(hud.clockHit.dataset.allowed, 'true');
  assert.deepEqual(clock(), sun);
  session.onTalk(12, 'P|@CLOCK 1620', 0);
  assert.deepEqual(clock(), sun);
  session.onTalk(-1, 'P|@CLOCK 1620', 0);
  assert.equal(hud.clockHit.dataset.allowed, 'true');
  assert.deepEqual(clock(), moon);
  session.onTalk(-1, 'P|@QS e=0 n=0 x=100 t=1620 g=0', 0);
  assert.equal(hud.clockHit.dataset.allowed, 'false');
  session.onTalk(-1, 'P|@CLOCK 0', 0);
  assert.deepEqual(clock(), sun);
});
