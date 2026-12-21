import assert from 'node:assert/strict';
import test from 'node:test';
import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';
import { areaItems } from '../src/ui/quest_inventory.ts';

const zoo = LATE_REGION_QUESTS.find(q => q.id === 'ld82');
const fat = { petId: 905, name: '雷尔胖', level: 1 };
const pair = [fat, { petId: 786, name: '波波顿', level: 1 }];
function step(pets, items = [], floor = 7000, now = [71,82], end = [81]) {
  return zoo.state({ pets, floor, now: n => now.includes(n), end: n => end.includes(n),
    has: n => items.includes(n), memo: () => [], compHas: () => '' }).step;
}
function check(s, floor, x, y, feed) {
  assert.deepEqual([s.where.floor, s.where.x, s.where.y], [floor, x, y]);
  if (feed) assert.ok(areaItems(floor, x, y).includes(feed));
}

test('动物园按指定饲料导航，升级后的雷尔胖和波波顿不能交', () => {
  check(step([]), 7001, 19, 46);
  check(step([{ ...fat, level: 2 }], ['雷尔胖专用饲料']), 7000, 83, 177, '雷尔胖专用饲料');
  check(step([fat], ['肉食性饲料一号']), 7001, 44, 8);
  check(step([fat, { ...pair[1], level: 2 }], ['肉食性饲料二号']), 7000, 165, 173, '肉食性饲料二号');
});

test('拉斯基跟随里拉拉进度，只有动物园养的能交', () => {
  const shell = ['不可思议的贝壳'];
  for (const petId of [758, 919]) check(step([...pair, { petId, name: '拉斯基', level: 1 }], shell), 7000, 83, 37);
  assert.match(step(pair, shell, 7000, [82]).text, /71/);
  const route = floor => step(pair, shell, floor, [71,82,83]);
  check(route(7000), 7000, 171, 72);
  check(route(60040), 60040, 21, 10);
  check(route(60041), 60044, 8, 7);
  check(route(60045), 60045, 8, 7);
  assert.match(step(pair, shell, 7000, [71,82], [81,83]).text, /找回/);
  check(step([...pair, { petId: 854, level: 2 }]), 7001, 29, 8);
});
