import assert from 'node:assert/strict';
import test from 'node:test';
import { Assets } from 'pixi.js';
import { WorldTextures, RETRY_MS } from '../src/world/textures.ts';
import { loadSpr } from '../src/sprites.ts';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { BattleUI } = await import('../src/ui/battle.ts');

test('同图合并请求，高清和原图分开。过期只卸载闲图，折返等卸载完再取', async t => {
  const cache = new WorldTextures(), release = Promise.withResolvers();
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const load = t.mock.method(Assets, 'load', async ({ src }) => ({
    src, source: { pixelWidth: 4096, pixelHeight: 4096 },
  }));
  const unload = t.mock.method(Assets, 'unload', () => release.promise);
  const current = cache.load('a.png');
  assert.equal(cache.load('a.png'), current);
  const live = new Set([await current]);
  const old = await cache.load('a.png?orig=1');
  now++;
  await cache.load('b.png');
  cache.trim(live, now);
  assert.equal(unload.mock.callCount(), 0);
  now += 6000;
  cache.trim(live, now);
  assert.deepEqual(unload.mock.calls.map(c => c.arguments[0]), ['a.png?orig=1']);
  assert.equal(cache.get('a.png'), await current);
  const back = cache.load('a.png?orig=1');
  assert.equal(load.mock.callCount(), 3);
  release.resolve();
  assert.notEqual(await back, old);
  assert.equal(load.mock.callCount(), 4);
});

test('下载失败不会每帧重试，也不会让失败永远留在缓存里', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const load = t.mock.method(Assets, 'load', async () => {
    if (!now) throw Error('暂时断线');
    return { source: { pixelWidth: 10, pixelHeight: 20 } };
  });
  const cache = new WorldTextures();
  await assert.rejects(cache.load('retry.png'), /断线/);
  for (let i = 0; i < 120; i++) cache.warm('retry.png');
  assert.equal(load.mock.callCount(), 1);
  now += RETRY_MS;
  cache.trim(new Set(), now);
  cache.warm('retry.png');
  assert.equal(await cache.load('retry.png'), cache.get('retry.png'));
  assert.equal(load.mock.callCount(), 2);
});

test('同时查看同一造型只读一次，失败后能重试，翻完整本图鉴不丢常用造型', async t => {
  let online = false;
  const request = t.mock.method(globalThis, 'fetch', async () => ({ ok: online, json: async () => ({ spr: 777 }) }));
  const first = loadSpr(777);
  assert.equal(loadSpr(777), first);
  assert.equal(await first, null);
  online = true;
  const hero = await loadSpr(777);
  assert.equal(request.mock.callCount(), 2);
  for (let i = 0; i < 453; i++) {
    await loadSpr(i);
    assert.equal(await loadSpr(777), hero);
  }
  await loadSpr(0);
  assert.equal(request.mock.callCount(), 456);
});

test('战斗重复刷新只排下一帧一次，帧编号为 0 也一样，结束后不再排', t => {
  const b = Object.create(BattleUI.prototype);
  b.active = true;
  b.animRaf = null;
  const frames = [];
  globalThis.requestAnimationFrame = fn => frames.push(fn) - 1;
  t.after(() => { delete globalThis.requestAnimationFrame; });
  for (let i = 0; i < 120; i++) b.requestFrame();
  assert.equal(frames.length, 1);
  b.animRaf = null;
  b.requestFrame();
  b.active = false;
  b.animRaf = null;
  b.requestFrame();
  assert.equal(frames.length, 2);
});

test('沙地常态静止，仅魔法地震时按相位重画，透底时不遮地图', () => {
  let renders = 0;
  const ctx = { clearRect: () => renders++, drawImage() {} };
  const b = Object.assign(Object.create(BattleUI.prototype), {
    active: true, root: {hidden: false}, groundNo: 148, opaque: false,
    stage: { piyoPoint: 0, quakeCur: 0 }, ground: {style: {}, width: 2400, height: 1600},
    quakeCv: {style: {}, hidden: true, getContext: () => ctx},
  });
  assert.equal(b.coversMap, false);
  b.opaque = true;
  assert.equal(b.coversMap, true);
  for (const no of [148, 149, 150]) {
    b.groundNo = no;
    b.stage.piyoPoint++;
    b.drawQuake();
    assert.equal(b.quakeCv.hidden, true);
    assert.equal(renders, 0);
  }
  b.stage.quaking = true;
  for (let i = 0; i < 5; i++) b.drawQuake();
  assert.equal(renders, 1);
  b.stage.piyoPoint++;
  b.drawQuake();
  assert.equal(renders, 2);
  b.stage.quaking = false;
  b.drawQuake();
  assert.equal(b.quakeCv.hidden, true);
  b.stage.quaking = true;
  b.drawQuake();
  assert.equal(renders, 3);
  b.active = false;
  assert.equal(b.coversMap, false);
});

test('大量切图按批卸载，失败的图允许以后再清，活跃图和刚用过的图都保留', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const cache = new WorldTextures();
  t.mock.method(Assets, 'load', async () => ({ source: { pixelWidth: 2048, pixelHeight: 2048 } }));
  let fail = true;
  const unload = t.mock.method(Assets, 'unload', async url => {
    if (url === '2' && fail) { fail = false; throw Error('重试'); }
  });
  const tiles = [];
  for (let n = 0; n < 52; n++) {
    now++;
    tiles.push(await cache.load(String(n)));
  }
  const live = new Set([tiles[0]]);
  now = 6000;
  assert.equal(cache.get('1'), tiles[1]);
  assert.equal(cache.trim(live, now), true);
  assert.equal(unload.mock.callCount(), 32);
  await new Promise(setImmediate);
  assert.equal(cache.trim(live, now), false);
  await new Promise(setImmediate);
  assert.equal(unload.mock.calls.filter(c => c.arguments[0] === '2').length, 2);
  assert.equal(cache.get('0'), tiles[0]);
  assert.equal(cache.get('1'), tiles[1]);
  assert.equal(tiles.filter((_, n) => cache.get(String(n))).length, 7); // 1 张使用中，6 张闲置共 96 MiB
});
