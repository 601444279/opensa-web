import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { port: '5280' };
globalThis.matchMedia = () => ({ matches: false });
globalThis.window = new EventTarget();
globalThis.document = new EventTarget();
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) };
const { Sound } = await import('../src/audio.ts');

test('电脑音量和原速在重新打开游戏后保留', () => {
  const sound = new Sound();
  sound.playBgm(4);
  sound.set({ bgm: 7, se: 3, pitch: { 4: 2, 5: 1 } });
  sound.bgmNo = 4;
  sound.setPitch(0);
  const saved = new Sound();
  assert.equal(saved.settings.bgm, 7);
  assert.equal(saved.settings.se, 3);
  assert.equal(saved.rate(4), 1);
  assert.ok(saved.rate(5) > 1);
});

test('手机忽略已保存的静音和变速设置', t => {
  t.mock.method(globalThis, 'matchMedia', () => ({ matches: true }));
  new Sound().set({ bgm: 0, se: 0, pitch: { 4: 3, 5: -2 } });
  const sound = new Sound();
  assert.equal(sound.rate(4), 1);
  assert.equal(sound.rate(5), 1);
  assert.equal(sound.settings.bgm, 15);
  assert.equal(sound.settings.se, 15);
});

test('解码期间切图又返回，只启动最后一次请求的音乐', async () => {
  const sound = new Sound();
  let starts = 0;
  sound.ctx = {
    createBufferSource: () => ({ playbackRate: {}, connect() {}, start() { starts++; } }),
    createGain: () => ({ gain: { setTargetAtTime() {} }, connect() {} }),
  };
  sound.load = async () => ({});
  sound.playBgm(4);
  sound.playBgm(5);
  sound.playBgm(4);
  await Promise.resolve();
  assert.equal(starts, 1);
  assert.equal(sound.playingBgm, 4);
});
