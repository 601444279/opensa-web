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
  for (const transmigration of [0,1,2]) {
    const sample = {...base,transmigration};
    const {speciesMin:lo, speciesMax:hi} = petGrowth(sample);
    for (const [pct,name] of [[0,'孱弱'],[0.5,'普通'],[0.65,'优秀'],[0.78,'稀有'],[0.88,'卓越'],[0.95,'极品']]) {
      const atk = (lo+(hi-lo)*pct)*100;
      const r = petGrowth({...sample,atk});
      assert.equal(r.grade.name,name);
      if (pct) assert.notEqual(petGrowth({...sample,atk:atk-0.001}).grade.name,name);
    }
    for (const level of [2,99,100,140]) {
      const r = petGrowth({...sample,level,atk:4*(level-1)});
      assert.equal(r.speciesMax,hi);
      assert.equal(r.pct,petGrowth(sample).pct);
    }
  }
});

test('99 级不锁，100 级及以后达标锁定，成长回落保留星芒，转生重新计算', () => {
  for (const transmigration of [0,1,2]) {
    const pet = {...base,transmigration};
    for (const level of [99,100,115]) {
      const stats = { ...pet,level,maxHp:3000,atk:500,def:500,quick:500 };
      const r = petGrowth(stats);
      assert.equal(r.grade.name,'完美');
      for (const axis of ['maxHp','atk','def','quick']) {
        const missing = petGrowth({...stats,[axis]:0});
        assert.equal(missing.locked,false);
        assert.notEqual(missing.grade.name,'完美');
      }
      assert.equal(r.locked,transmigration>0 && level>=100);
    }
    assert.equal(isPerfect(pet),false);
    pet.peakGrowth = 10;
    assert.equal(petGrowth(pet).locked,false);
    pet.perfectTurn = transmigration + 1;
    assert.equal(petGrowth({...pet,transmigration:(transmigration+1)%3}).locked,false);
    const r = petGrowth(pet);
    assert.equal(r.score,4);
    if (!transmigration) { assert.equal(r.locked,false); assert.equal(isPerfect(pet),false); continue; }
    assert.match(gradeTip(r),/完美已锁定/);
    assert.equal(isPerfect(pet),true);
    Object.assign(pet,{level:1,peakGrowth:undefined,allocPoint:0x10101010,petRank:1});
    assert.equal(isPerfect(pet),false);
  }
});

test('转宠合计到顶但单项未满评为极品，四项同时到顶才完美', () => {
  const grade = (petId, transmigration, points, petRank) => petGrowth({
    petId, transmigration, level:1, allocPoint:points.reduce((n,x)=>n*256+x,0), petRank
  });
  assert.equal(grade(1,0,[22,14,17,27],5).grade.name,'完美');
  const best = grade(1,1,[29,28,31,41],1);
  assert.ok(Math.abs(best.speciesMax-6.148370499386507)<1e-10);
  assert.notEqual(best.grade.name,'完美');
  assert.equal(grade(1,1,[29,28,30,41],1).grade.name,'极品');
  const second = grade(92,2,[52,62,44,48],0);
  assert.equal(second.grade.name,'极品');
  assert.ok(Math.abs(second.speciesMin-6.973125577515248)<1e-10);
  assert.ok(Math.abs(second.ref.avg.slice(1).reduce((a,x)=>a+x)-7.961725488174375)<1e-10);
  assert.equal(grade(92,0,[29,38,18,22],1).grade.name,'完美');
  assert.equal(grade(92,1,[42,51,32,36],0).grade.name,'完美');
});

test('原有转宠按旧区间评级，旧一转升级为新二转时按两次实际规则计算', () => {
  const grade = (turns, full) => petGrowth({
    petId:1, transmigration:turns, level:1, petRank:3, allocPoint:0x1415171e,
    growthData:'1,1,0,0,0,0,'+full
  });
  assert.ok(Math.abs(grade(1,0).speciesMax-5.020222847919838)<1e-10);
  assert.equal(grade(1,0).grade.name,'极品');
  assert.ok(grade(2,0).speciesMax < grade(2,1).speciesMax);
  assert.ok(grade(2,1).speciesMax < grade(2,2).speciesMax);
  assert.equal(grade(1,0).grade.name,'极品');
});

test('红暴新转生与旧档分别评级，跨版本二转不覆盖一转历史', () => {
  const grade = (transmigration, history) => petGrowth({
    petId:303, transmigration, level:1, petRank:0, allocPoint:0x21322027,
    growthData:'1,1,0,0,0,0,'+history
  });
  assert.equal(grade(1,1).theoryScore.toFixed(2),'7.03');
  assert.equal(grade(1,1).grade.name,'卓越');
  assert.equal(grade(1,1).speciesMax.toFixed(2),'7.15');
  assert.equal(grade(1,3).speciesMax.toFixed(2),'6.35');
  assert.equal(new Set([0,1,2,3,4,5].map(h => grade(2,h).ref.avg[1])).size,6);
});
