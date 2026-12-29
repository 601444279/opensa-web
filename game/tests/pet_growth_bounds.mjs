import assert from 'node:assert/strict';
import test from 'node:test';
import { rollTransPoints } from '../src/ui/pet_simulation.ts';
import { refGrowth } from '../src/ui/petgrowth.ts';

test('零基础成长不会下溢，大数不会挤占相邻属性', () => {
  const rock = { base: [200, 0, 50, 0], rank: 0 };
  assert.deepEqual(rollTransPoints(rock, 0, () => -2).points, [198, 0, 48, 0]);
  assert.deepEqual(rollTransPoints({ ...rock, base: [300, 1, 20, 254] }, 0, () => 2).points, [255, 3, 22, 255]);
  assert.equal(refGrowth(rock).min[3], refGrowth(rock).avg[3]);
});
