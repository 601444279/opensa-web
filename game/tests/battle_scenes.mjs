import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBattleScene } from '../src/ui/battle_scenes.ts';

test('0～219 每号只解码一张独立战场图', async t => {
  const original = globalThis.Image;
  t.after(() => { globalThis.Image = original; });
  const requests = [];
  globalThis.Image = class {
    async decode() { requests.push(this.src); }
  };
  for (let i = 0; i < 220; i++) {
    const name = String(i).padStart(3, '0');
    const image = await loadBattleScene(i);
    assert.equal(image.src, '/api/battle/' + name + '.webp');
  }
  for (const i of [-1, 220, 2.5, NaN]) assert.equal(await loadBattleScene(i), null);
  assert.equal(requests.length, 220);
  assert.equal(new Set(requests).size, 220);
});

test('缺图回退原版地砖，高清图恢复后可以重新加载', async t => {
  const original = globalThis.Image;
  t.after(() => { globalThis.Image = original; });
  let missing = true;
  globalThis.Image = class {
    async decode() { if (missing) throw new Error('缺图'); }
  };
  assert.equal(await loadBattleScene(217), null);
  missing = false;
  assert.ok(await loadBattleScene(217));
});

test('战场整张绘制一次，迟到的上一场图片不会覆盖当前场景', async t => {
  const { Image, location, window } = globalThis;
  t.after(() => Object.assign(globalThis, { Image, location, window }));
  globalThis.location = { port: '5280' };
  globalThis.window = {};
  const { BattleUI } = await import('../src/ui/battle.ts');
  const late = Promise.withResolvers();
  globalThis.Image = class {
    async decode() { if (this.src.endsWith('133.webp')) await late.promise; }
  };
  const draws = [];
  const ctx = { clearRect() {}, drawImage(img, ...rect) { draws.push([img.src, ...rect]); } };
  const b = Object.assign(Object.create(BattleUI.prototype), {
    ground: { style: {}, getContext: () => ctx },
  });
  b.drawGround(133);
  const previous = b.groundReady;
  b.drawGround(140);
  await b.groundReady;
  late.resolve();
  await previous;
  assert.deepEqual(draws, [['/api/battle/140.webp', 0, 0, b.ground.width, b.ground.height]]);
  assert.equal(b.opaque, true);
});
