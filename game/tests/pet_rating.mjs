import assert from 'node:assert/strict';
import test from 'node:test';
import data from '../src/data/encounter.json' with { type: 'json' };
import { petGrowth, loadPetBase, gradeTip } from '../src/ui/petgrowth.ts';
import { isPerfect } from '../src/ui/pet_sparkle.ts';

test.before(async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => ({ json: async () => data });
  try { await loadPetBase(); } finally { globalThis.fetch = orig; }
});
const base = {petId:94, level:101, ylv:1, yhp:30, yatk:0, ydef:0, yquick:0, maxHp:900, def:0, quick:0, atk:400};

test('固定区间各门槛按原始数值判定，等级不改变上下限', () => {
  const {speciesMin:lo, speciesMax:hi} = petGrowth(base);
  for (const [pct,name] of [[0,'孱弱'],[0.5,'普通'],[0.75,'优秀'],[0.95,'稀有'],[0.99,'卓越'],[0.995,'极品'],[1,'完美']]) {
    const atk = (lo+(hi-lo)*pct)*100;
    const r = petGrowth({...base,atk});
    assert.equal(r.grade.name,name);
    if (pct) assert.notEqual(petGrowth({...base,atk:atk-0.001}).grade.name,name);
  }
  for (const level of [2,99,100,140]) {
    const r = petGrowth({...base,level,atk:4*(level-1)});
    assert.equal(r.speciesMax,hi);
    assert.equal(r.pct,petGrowth(base).pct);
  }
});

test('99 级不锁，100 级及以后达标锁定，成长回落保留星芒，转生重新计算', () => {
  for (const transmigration of [0,1,2]) {
    const pet = {...base,transmigration};
    for (const level of [99,100,115]) {
      const r = petGrowth({...pet,level,atk:10*(level-1)});
      assert.equal(r.locked,level>=100);
    }
    assert.equal(isPerfect(pet),false);
    pet.peakGrowth = 10;
    const r = petGrowth(pet);
    assert.equal(r.score,4);
    assert.match(gradeTip(r),/完美已锁定/);
    assert.equal(isPerfect(pet),true);
    Object.assign(pet,{level:1,peakGrowth:undefined,allocPoint:0x10101010,petRank:1});
    assert.equal(isPerfect(pet),false);
  }
});
