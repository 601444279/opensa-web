import assert from 'node:assert/strict';
import test from 'node:test';
import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';
import { teamInventory } from '../src/ui/quest_inventory.ts';

const dodo = LATE_REGION_QUESTS.find(q => q.id === 'ly125');
function target(floor, ...items) {
  const bag = teamInventory(['不可思议的贝壳', ...items].map(name => ({ name })));
  const { step } = dodo.state({ ...bag, floor, level: 119, pets: [], compHas: () => '',
    end: n => [4, 81].includes(n), now: n => n === 125 });
  return step.where;
}

test('阿谷拔同时给签名板和钥匙后先回帕加，换完巧克力再进基地', () => {
  const key = '暴龙秘密基地之钥';
  assert.deepEqual(target(60066, '库沙达的签名板', key),
    { floor: 708, x: 130, y: 137, who: '帕加' });
  assert.deepEqual(target(708, key, '帕加的巧克力'),
    { floor: 60072, x: 44, y: 48, who: '布洛沙达' });
  assert.equal(target(60075, key).floor, 60075);
  assert.equal(target(60077, '飞龙蛋').floor, 60069);
  assert.equal(target(60068, '飞龙蛋').floor, 60068);
});

test('库沙达五层避开送去萨伊洛的守卫，第二场回头打身旁的暴龙ＧＰ团', () => {
  const bag = teamInventory(['不可思议的贝壳', '暴龙秘密基地之钥'].map(name => ({ name })));
  function next(x, y) {
    const { step } = dodo.state({ ...bag, floor: 60076, x, y, level: 119, pets: [],
      end: n => [4, 81].includes(n), now: n => n === 125 });
    return [step.where.floor, step.where.x, step.where.y];
  }
  assert.deepEqual(next(54, 78), [60076, 27, 36]);
  assert.deepEqual(next(40, 39), [60076, 27, 36]);
  assert.deepEqual(next(40, 11), [60076, 40, 12]);
  assert.deepEqual(next(53, 29), [60076, 53, 24]);
  assert.deepEqual(next(27, 5), [60077, 40, 40]);
});

test('带蛋进入飞龙迷宫后找布兰恩，只有真山顶才交蛋', () => {
  const bag = teamInventory(['不可思议的贝壳', '飞龙蛋'].map(name => ({ name })));
  function next(floor, x, y, dragonGuard = 0) {
    return dodo.state({ ...bag, floor, x, y, dragonGuard, level: 119, pets: [],
      end: n => [4, 81].includes(n), now: n => n === 125 }).step.where;
  }
  assert.deepEqual(next(60069, 32, 38), { floor: 60069, x: 52, y: 49, who: '阿谷拔' });
  const guard = { floor: 60067, x: 120, y: 117, who: '布兰恩' };
  assert.deepEqual(next(60067, 121, 8), guard);
  assert.deepEqual(next(60066, 43, 32), guard);
  assert.deepEqual(next(60068, 12, 22, 1), { ...guard, x: 111 });
  assert.deepEqual(next(60068, 25, 34), { floor: 60068, x: 27, y: 34, who: '阿谷拔' });
});
