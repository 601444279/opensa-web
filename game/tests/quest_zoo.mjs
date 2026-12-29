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

test('动物园按指定饲料导航，升级后的雷尔胖和波波顿也能交', () => {
  check(step([]), 7001, 19, 46);
  check(step([], ['雷尔胖专用饲料']), 7000, 83, 177, '雷尔胖专用饲料');
  check(step([fat], ['肉食性饲料一号']), 7001, 44, 8);
  check(step([{ ...fat, level: 2 }], ['肉食性饲料二号']), 7000, 165, 173, '肉食性饲料二号');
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

test('动物园和里拉拉按背包显示名、白萝卜品质及咬痕同步导航', () => {
  for (const q of [zoo, LATE_REGION_QUESTS.find(q => q.id === 'ld83')]) {
    const next = (items, memo) => q.state({ pets: pair, floor: 7000, now: n => [71,82,83].includes(n),
      end: n => n === 81, has: n => n === '不可思议的贝壳' || items.includes(n) || (n === '白萝卜' && !!memo),
      memo: () => memo ? [memo] : [], compHas: () => '' }).step;
    const bag = ['可以挖萝卜的铲子','普通的红萝卜'];
    check(next(bag),7000,176,73);
    assert.match(next(bag).tip,/红萝卜4.*1～3号也能交.*红白各一根/);
    for (const white of ['普通白萝卜','伯特需要的白萝卜']) {
      check(next([bag[0]],white),7000,176,71);
      for (const red of ['普通的红萝卜','大的红萝卜','有光泽的红萝卜','柯奥产的红萝卜'])
        check(next([red],white),7000,171,72);
    }
    assert.equal(next([...bag,'上等白萝卜']).where,undefined);
    check(next(['上等白萝卜']),7000,83,37);
    const bite = n => '咬过的白萝卜 (' + n + '/11)';
    check(next([],bite(7)),7000,25,157,'白萝卜');
    check(next(['格尔希洛的项圈'],bite(7)),7000,83,37);
    check(next([],bite(9)),7000,108,144,'白萝卜');
    check(next(['黑色的服'],bite(9)),7000,83,37);
    check(next([],bite(10)),60040,21,10);
  }
});
