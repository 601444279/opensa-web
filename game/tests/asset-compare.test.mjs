import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/ui/asset_compare_model.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const {
  actionName,
  compareFrameRect,
  coverageKind,
  coverageLabel,
  filterCatalogItems,
  fitFrames,
  frameFallsBack,
  nextPlaybackDir,
  playbackActions,
  playbackFitFrames,
  playbackFrameIndex,
  selectPlayback,
} = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

const frame = (bmp, w = 10, h = 12, ox = 0, oy = 0, dx = 0, dy = 0) => ({ bmp, w, h, ox, oy, dx, dy });

const spr = {
  still: frame(1),
  actions: {
    '10': {
      '2': { time: 400, frames: [frame(12)] },
      '1': { time: 400, frames: [frame(11)] },
    },
    '3': {
      '2': { time: 800, frames: [frame(22)] },
      '1': { time: 800, frames: [frame(21), frame(23)] },
      '3': { time: 800, frames: [] },
    },
  },
};

test('动作排序、名称和无效帧过滤', () => {
  assert.equal(actionName(3), '站立（3）');
  assert.equal(actionName(99), '动作 99');
  assert.deepEqual(playbackActions(spr), [
    { id: 3, label: '站立（3）', dirs: [1, 2] },
    { id: 10, label: '防御（10）', dirs: [1, 2] },
  ]);
});

test('默认选站立/方向 1，缺失时按方向 1、首方向、静止图回落', () => {
  const normal = selectPlayback(spr);
  assert.equal(normal.kind, 'anim');
  assert.equal(normal.action, 3);
  assert.equal(normal.dir, 1);
  assert.deepEqual(normal.frames.map((f) => f.bmp), [21, 23]);

  const picked = selectPlayback(spr, 3, 2);
  assert.equal(picked.dir, 2);
  assert.deepEqual(picked.frames.map((f) => f.bmp), [22]);

  const fallbackDir = selectPlayback(spr, 3, 9);
  assert.equal(fallbackDir.dir, 1);

  const noDir1 = selectPlayback({
    actions: { '4': { '0': { time: 300, frames: [frame(31)] } } },
  }, 4, 9);
  assert.equal(noDir1.dir, 0);
  assert.equal(noDir1.frames[0].bmp, 31);

  const still = selectPlayback({ still: frame(41) }, 3, 1);
  assert.equal(still.kind, 'still');
  assert.equal(still.frames[0].bmp, 41);
  assert.equal(selectPlayback({}, 3, 1), null);
});

test('当前动作整组方向帧用于统一适配范围', () => {
  const playback = selectPlayback(spr, 3, 1);
  const frames = playbackFitFrames(spr, playback);
  assert.deepEqual(frames.map((f) => f.bmp), [21, 23, 22]);
  assert.deepEqual(playbackFitFrames(spr, selectPlayback({ still: frame(1) })), [frame(1)]);
  assert.deepEqual(playbackFitFrames(spr, null), []);
});

test('动画帧按整轮时间推进并循环', () => {
  const playback = selectPlayback(spr, 3, 1);
  assert.equal(playbackFrameIndex(0, playback), 0);
  assert.equal(playbackFrameIndex(399, playback), 0);
  assert.equal(playbackFrameIndex(400, playback), 1);
  assert.equal(playbackFrameIndex(800, playback), 0);
  const still = selectPlayback({ still: frame(1) });
  assert.equal(playbackFrameIndex(9999, still), 0);
});

test('点击切换方向只在当前动作已有方向间循环', () => {
  const first = selectPlayback(spr, 3, 1);
  assert.equal(nextPlaybackDir(first), 2);
  const second = selectPlayback(spr, 3, 2);
  assert.equal(nextPlaybackDir(second), 1);
  const single = selectPlayback({
    actions: { '4': { '1': { time: 300, frames: [frame(31)] } } },
  }, 4, 1);
  assert.equal(nextPlaybackDir(single), null);
  assert.equal(nextPlaybackDir(selectPlayback({ still: frame(1) })), null);
  assert.equal(nextPlaybackDir(null), null);
});

test('原版/高清共用同一逻辑坐标系和尺寸', () => {
  const frames = [
    frame(1, 10, 10, -5, -10),
    frame(2, 20, 16, -10, -16, 2, 3),
  ];
  const fit = fitFrames(frames, 100, 100, 10);
  assert.ok(fit.k > 0);
  const rect = compareFrameRect(frames[0], fit);
  assert.ok(rect.w > 0 && rect.h > 0);
  const origin = compareFrameRect(frame(1, 10, 10, 0, 0), fitFrames([frame(1, 10, 10, 0, 0)], 100, 100, 10));
  assert.ok(origin.w > rect.w);
  assert.equal(fitFrames([], 100, 100), null);
  const natural = fitFrames([frame(1, 20, 10, 0, 0)], 400, 400, 12, 2);
  assert.equal(natural.k, 2);
  assert.equal(fitFrames([frame(1, 20, 10, 0, 0)], 400, 400, 12).k, 8);
  assert.equal(fitFrames([frame(1, 20, 10, 0, 0)], 32, 32, 12, 2).k, 0.4);
});

test('目录搜索覆盖名称、编号和别名，且不区分大小写', () => {
  const items = [
    { id: '104000', sprite: 104000, name: '机暴', aliases: ['暴龙', 'T-Rex'], hasHd: true, coverage: { total: 4, hd: 2, missing: 2 } },
    { id: '100001', sprite: 100001, name: '人物', hasHd: false, coverage: { total: 2, hd: 0, missing: 2 } },
  ];
  assert.equal(filterCatalogItems(items, '').length, 2);
  assert.equal(filterCatalogItems(items, 't-rex')[0].id, '104000');
  assert.equal(filterCatalogItems(items, '100001')[0].id, '100001');
  assert.equal(filterCatalogItems(items, '暴龙')[0].id, '104000');
  assert.equal(filterCatalogItems(items, '不存在').length, 0);
  assert.deepEqual(filterCatalogItems(items, '', 'hd').map((item) => item.id), ['104000']);
  assert.deepEqual(filterCatalogItems(items, '', 'none').map((item) => item.id), ['100001']);
  assert.deepEqual(filterCatalogItems(items, '暴龙', 'hd').map((item) => item.id), ['104000']);
  assert.equal(filterCatalogItems(items, '暴龙', 'none').length, 0);
});

test('覆盖率状态和缺帧来源标记', () => {
  assert.equal(coverageKind({ total: 4, hd: 4, missing: 0 }), 'full');
  assert.equal(coverageKind({ total: 4, hd: 1, missing: 3 }), 'partial');
  assert.equal(coverageKind({ total: 4, hd: 0, missing: 4 }), 'none');
  assert.equal(coverageKind({ total: 0, hd: 0, missing: 0 }), 'empty');
  assert.equal(coverageLabel({ total: 4, hd: 4, missing: 0 }), '完整高清');
  assert.equal(coverageLabel({ total: 4, hd: 2, missing: 2 }), '部分高清 2/4');
  assert.equal(coverageLabel({ total: 4, hd: 0, missing: 4 }), '无高清（回退原版 4 帧）');
  assert.equal(coverageLabel({ total: 0, hd: 0, missing: 0 }), '无造型数据');
  assert.equal(frameFallsBack({ '7': 'hd', '8': 'orig' }, 7), false);
  assert.equal(frameFallsBack({ '7': 'hd', '8': 'orig' }, 8), true);
  assert.equal(frameFallsBack(undefined, 8), true);
});
