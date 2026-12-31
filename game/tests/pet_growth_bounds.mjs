import assert from 'node:assert/strict';
import test from 'node:test';
import { transBase, transDistribution, unpackPoints } from '../src/ui/pet_simulation.ts';
import { refGrowth } from '../src/ui/petgrowth.ts';

test('零基础成长不会下溢，大数不会挤占相邻属性', () => {
  const rock = { base: [200, 0, 50, 0], rank: 0 };
  assert.deepEqual(unpackPoints(transDistribution(rock, 0).keys().next().value), [198, 0, 48, 0]);
  assert.deepEqual(unpackPoints([...transDistribution({ ...rock, base: [300, 1, 20, 254] }, 0).keys()].at(-1)), [255, 3, 22, 255]);
  assert.equal(refGrowth(rock).min[3], refGrowth(rock).avg[3]);
});

// 直接展开四项的笛卡尔积，独立对照逐轴合并算法。
test('乌力一转、二转每种成长点的路径数与完整枚举一致', () => {
  const b = { base: [20,12,15,25], rank: 5 };
  const offsets = Array.from({length:625}, (_, n) => [1,5,25,125].map(k => Math.floor(n/k)%5-2));
  let centers = new Map([[b.base.join(), 1]]);
  for (let turn = 0; turn <= 2; turn++) {
    const expected = new Map();
    for (const [key, ways] of centers) {
      const center = key.split(',').map(Number);
      for (const d of offsets) {
        const packed = center.reduce((k, x, i) => 256*k + x+d[i], 0);
        expected.set(packed, (expected.get(packed) ?? 0) + ways);
      }
    }
    assert.deepEqual(transDistribution(b, turn), expected);
    assert.equal([...expected.values()].reduce((a,x) => a+x),625**(turn+1));
    if (turn === 2) break;
    centers = new Map();
    for (const [key, ways] of expected) {
      const p = [24,16,8,0].map(k => key >>> k & 255);
      const sum = p.reduce((a,x) => a+x);
      const rank = turn ? [130,100,95,85,80,0].findIndex(n => sum >= n) : b.rank;
      const budget = Math.min(turn ? 200 : 150, sum + 9 + Math.floor(30 / [11,9,8,7,6,5][rank]));
      const next = p.map(x => Math.floor((50+4*x)*budget/(150+4*sum))).join();
      centers.set(next,(centers.get(next) ?? 0)+ways);
    }
  }
});

test('满养原版四项各50、总档150，红暴122级达上限，机暴二转沿用实际档', () => {
  const red = [21,39,22,27];
  for (const level of [122,130,140]) assert.deepEqual(transBase(red,0,1,level),[27,42,28,32]);
  assert.notDeepEqual(transBase(red,0,1,121),[27,42,28,32]);
  assert.deepEqual(transBase([23,35,25,21],0,1),[28,38,30,27]);
  assert.deepEqual(transBase([28,38,30,27],1,2),[34,42,35,33]);
  assert.deepEqual(transBase([40,40,40,40],0,1),[39,39,39,39]);
  assert.deepEqual(transBase([50,50,50,50],0,2),[52,52,52,52]);
});
