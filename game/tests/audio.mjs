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

test('手机和电脑都能保存零音量，静音开关不覆盖两路音量', t => {
  t.mock.method(globalThis, 'matchMedia', () => ({ matches: true }));
  new Sound().set({ bgm: 0, se: 0 });
  const sound = new Sound();
  assert.equal(sound.settings.bgm, 0);
  assert.equal(sound.settings.se, 0);
  sound.set({ se: 9 });
  sound.toggleMute();
  const saved = new Sound();
  assert.equal(saved.settings.muted, true);
  saved.toggleMute();
  assert.deepEqual([saved.settings.muted, saved.settings.bgm, saved.settings.se], [false, 0, 9]);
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

test('地图、战斗、断线之间始终只留一条音乐循环', async () => {
  const sound = new Sound();
  let live = 0, connections = 0;
  sound.ctx = {
    createBufferSource: () => ({
      playbackRate: {}, connect() {}, start() { live++; }, stop() { live--; },
    }),
    createGain: () => ({ gain: { setTargetAtTime() {} }, connect() { connections++; }, disconnect() { connections--; } }),
  };
  sound.load = async () => ({});
  for (const n of [4, 5, 0, 4]) {
    sound.playBgm(n);
    assert.equal(live, 0);
    await Promise.resolve();
    assert.deepEqual([live, connections], [1, 1]);
  }
  sound.stopBgm();
  assert.deepEqual([live, connections], [0, 0]);
});

test('静音立即切断总音量，再按恢复调好的比例', () => {
  const sound = new Sound();
  const node = () => ({ gain: { value: 1, cancelScheduledValues() {},
    setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; } } });
  sound.ctx = { currentTime: 0 };
  sound.masterGain = node(); sound.musicGain = node(); sound.seGain = node();
  sound.set({ bgm: 0, se: 8, muted: false });
  const se = sound.seGain.gain.value;
  sound.toggleMute();
  assert.equal(sound.masterGain.gain.value, 0);
  sound.toggleMute();
  assert.ok(sound.masterGain.gain.value > 0 && se > 0);
  assert.equal(sound.musicGain.gain.value, 0);
  assert.equal(sound.seGain.gain.value, se);
});

test('后台仅暂停触屏端音乐', t => {
  let paused = 0;
  const ctx = { suspend: async () => { paused++; } };
  new Sound().ctx = ctx;
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(paused, 0);
  t.mock.method(globalThis, 'matchMedia', () => ({ matches: true }));
  new Sound().ctx = ctx;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(paused, 1);
  document.hidden = false;
});
