import test from 'node:test';
import assert from 'node:assert/strict';
import { carving } from '../src/ui/pet_chart.ts';
import { refGrowth } from '../src/ui/petgrowth.ts';

function radii(values, ref) {
  const dots = [...carving(values, ref).matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)];
  assert.equal(dots.length, 4);
  // 图中上、右、下、左依次为血、攻、敏、防。
  return [-dots[0][2]/23, dots[1][1]/28, dots[2][2]/23, -dots[3][1]/28].map(x => Math.round(x * 1000) || 0);
}

test('四维图从零起算，半值居中，超过上限只截断图形', () => {
  const ref = { min: [8, 3, 2, 0], max: [10, 4, 3, 0] };
  assert.deepEqual(radii([0, 2, 4, 0], ref), [0, 500, 0, 1000]);
  assert.match(carving([0, 2, 4, 0], ref), /防4\.00/);
});

test('卡达鲁卡斯和葛雷马恩低于同种理论下限的实测成长仍按上限比例显示', () => {
  const turtle = refGrowth({base: [25,23,40,6], rank: 2});
  const gold = refGrowth({base: [23,40,22,30], rank: 0});
  assert.deepEqual(radii([572,95,144,27].map(n => n/61), turtle), [911,856,826,906]);
  assert.deepEqual(radii([588,145,94,96].map(n => n/66), gold), [873,898,890,849]);
});
