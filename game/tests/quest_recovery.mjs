import assert from 'node:assert/strict';
import test from 'node:test';
import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';
test('巴克只为战后未领的角色指引返回仓库，已领或还宠优先走后续', () => {
  const q = LATE_REGION_QUESTS.find(q => q.id === 'ld88');
  const step = (floor, now, end = [81], pets = []) => q.state({floor, pets, level: 100,
    has: () => true, now: n => now.includes(n), end: n => end.includes(n)}).step;
  assert.match(step(7200, []).tip, /先找巴克.*双头叉/);
  assert.match(step(7001, [88]).text, /打赢拿/);
  assert.match(step(7001, [88, 214]).text, /补领/);
  assert.match(step(7001, [214], [81, 88]).text, /补领/);
  for (const floor of [60212, 60210]) {
    assert.equal(step(floor, [88]).where.floor, floor);
    assert.match(step(floor, [88, 214], [81], Array(5).fill({})).text, /空宠位/);
  }
  assert.match(step(60212, [88, 89]).text, /把莫拉司带回/);
  assert.match(step(60213, [88, 89], [81], [{petId: 908}]).text, /交还/);
  assert.match(step(7001, [88], [81, 89]).text, /邬莉叶/);
});
