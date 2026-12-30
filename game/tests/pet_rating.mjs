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

test('140 级转生的同种理论上限可由实际点数组合达到，零转满点不保证延续', () => {
  const grade = (petId, transmigration, points, petRank) => petGrowth({
    petId, transmigration, level:1, allocPoint:points.reduce((n,x)=>n*256+x,0), petRank
  });
  assert.equal(grade(1,0,[22,14,17,27],5).grade.name,'完美');
  const best = grade(1,1,[24,21,23,31],2);
  assert.ok(Math.abs(best.speciesMax-5.020222847919838)<1e-10);
  assert.notEqual(best.grade.name,'完美');
  assert.equal(grade(1,1,[20,21,23,30],3).grade.name,'完美');
  const second = grade(92,2,[37,44,30,32],0);
  assert.equal(second.grade.name,'完美');
  assert.ok(Math.abs(second.speciesMin-4.6142985728207755)<1e-10);
  assert.ok(Math.abs(second.ref.avg.slice(1).reduce((a,x)=>a+x)-5.542846782300948)<1e-10);
  assert.equal(grade(92,0,[29,38,18,22],1).grade.name,'完美');
  assert.equal(grade(92,1,[33,41,24,27],1).grade.name,'完美');
});
