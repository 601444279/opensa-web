import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeLabel, gradeTip, loadPetBase, petGrowth, refGrowth, totalGrowth } from '../src/ui/petgrowth.ts';
import data from '../src/data/encounter.json' with { type: 'json' };

test.before(async () => {
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ json: async () => ({pets:[...data.pets, {no:999999, base:[26,50,18,33], rank:0}]}) });
    await loadPetBase();
  } finally { globalThis.fetch = orig; }
});

test('未转奇宝一级预估与升一级实测分开，短期成长可以超过先天上限', () => {
  const pet = { petId: 294, petRank: 2, allocPoint: 0x14160a2a, level: 1, transmigration: 0 };
  const initial = petGrowth(pet);
  assert.equal(initial.theoryScore.toFixed(2), '4.83');
  assert.equal(Number(initial.speciesMax.toFixed(2)), 5.23);
  const next = petGrowth({ ...pet, level: 2, ylv: 1, yhp: 34, maxHp: 43,
    yatk: 5, ydef: 3, yquick: 8, atk: 7, def: 5, quick: 11 });
  assert.equal(next.score, 7);
});

test('成长总分与区间达成率不随血量改变', () => {
  const pet = { allocPoint: 0x18261014, petRank: 1, petId: 1, level: 21, ylv: 1, yhp: 50, yatk: 5, ydef: 3, yquick: 4, atk: 25, def: 23, quick: 34 };
  const a = petGrowth({ ...pet, maxHp: 150 });
  const b = petGrowth({ ...pet, maxHp: 400 });
  assert.deepEqual(petGrowth({ ...pet, maxHp: 195, atk: 28, def: 36, quick: 40, gearHp: 45, gearAtk: 3, gearDef: 13, gearQuick: 6 }), a);
  assert.notEqual(a.growth[0], b.growth[0]);
  assert.equal(totalGrowth(a.growth), 3.5);
  assert.equal(totalGrowth(b.growth), 3.5);
  assert.ok(a.grade);
  assert.equal(a.pct, b.pct);
  assert.equal(a.grade, b.grade);
});

test('图鉴所有模板上下限和均值只合计攻防敏', () => {
  for (const p of data.pets) {
    for (const g of Object.values(refGrowth(p))) {
      assert.equal(totalGrowth(g), g[1] + g[2] + g[3], p.name);
      assert.ok(Number.isFinite(totalGrowth(g)));
    }
  }
});

const dragon = (levels, atk, def, quick, extra = {}) => petGrowth({
  petId: 94, allocPoint: 0x18261014, petRank: 1, level: levels + 1, ylv: 1, yhp: 30, yatk: 0, ydef: 0, yquick: 0, maxHp: 500, atk, def, quick, ...extra,
});

test('1 级按先天预估评级，2 级起按实测成长动态评级', () => {
  const first = dragon(0, 0, 0, 0);
  assert.deepEqual(first.theory, refGrowth(data.pets.find(p => p.no === 94)).avg);
  assert.equal(first.theoryScore.toFixed(2), '4.68');
  assert.equal(first.growth, undefined);
  assert.equal(gradeLabel(first), '普通');
  assert.match(gradeTip(first), /1 级按先天/);
  const top = {allocPoint: 0x1a281216};
  assert.equal(gradeLabel(dragon(0,0,0,0,top)), '完美');
  assert.equal(gradeLabel(dragon(1,1,1,1,top)), '孱弱');
  assert.equal(gradeLabel(dragon(2,6,4,4,top)), '完美');
  // 合计达标不能代替四项全满。
  assert.notEqual(gradeLabel(dragon(1,2,2,1)), '完美');
  assert.equal(gradeLabel(dragon(1,2,2,1)), '极品');
  assert.equal(dragon(0,0,0,0,{allocPoint:0}).grade, undefined);
  assert.equal(dragon(1,2,1,2,{ylv:2}).grade, undefined);
  assert.equal(dragon(1,2,1,2,{yatk:undefined}).grade, undefined);
  assert.equal(dragon(10,20,20,10,{ylv:0}).grade, undefined);
  for (const [levels, atk, def, quick, score] of [[2,4,4,4,6],[12,28,16,13,4.75],[13,30,17,15,4.77],[100,200,200,100,5]]) {
    const pet = dragon(levels, atk, def, quick);
    assert.equal(pet.score, (atk+def+quick)/levels);
    assert.equal(pet.score.toFixed(2), score.toFixed(2));
    assert.ok(pet.grade);
    assert.match(gradeTip(pet), /同种均值 4.68/);
    assert.equal(pet.theory, undefined);
  }
});

test('同转同模板实测同分同档，成长档和个体点数只影响预估', () => {
  const refs = new Set();
  for (const transmigration of [0, 1, 2]) {
    const a = dragon(10,20,17,10,{ transmigration });
    const b = dragon(10,20,17,10,{ transmigration, allocPoint: 0x1a281216 });
    const c = dragon(10,20,17,10,{ transmigration, petRank: 0 });
    assert.equal(c.theoryScore, undefined);
    assert.equal(c.pct,a.pct);
    assert.equal(a.grade,b.grade);
    assert.equal(a.ref, b.ref);
    refs.add(totalGrowth(a.ref.avg));
    if (transmigration) assert.match(gradeTip(a), /130 级/);
    else assert.match(gradeTip(b), /达成率/);
  }
  assert.equal(refs.size, 3);
});

test('旧服无成长点也按扬奇洛斯的实测成长评级', () => {
  // 按 1 级起算反推与截图各项成长一致的初值。
  const pets = [
    { level: 93, maxHp: 945, atk: 223, def: 127, quick: 113, yhp: 56, yatk: 13, ydef: 7, yquick: 6 },
    { level: 94, maxHp: 1010, atk: 208, def: 139, quick: 120, yhp: 58, yatk: 12, ydef: 7, yquick: 7 },
  ];
  const rate = pet => petGrowth({ petId: 92, ylv: 1, transmigration: 0, ...pet });
  const [a, b] = pets.map(rate);
  assert.deepEqual([a.score, b.score].map(x => x.toFixed(2)), ['4.75', '4.74']);
  assert.ok(a.grade && b.grade && a.pct >= b.pct);
  assert.equal(b.theory, undefined);
});

test('4级格鲁西斯按实测总成长评级，5.00 高于 4.67 且单项未满不评完美', () => {
  const pet = {petId:193, level:4, ylv:1, yatk:8, yquick:6, quick:12, petRank:2};
  const a = petGrowth({...pet, maxHp:61, yhp:35, atk:14, def:7, ydef:4, allocPoint:0x141e0d1c});
  const b = petGrowth({...pet, maxHp:57, yhp:32, atk:13, def:8, ydef:5, allocPoint:0x151f0e1d});
  assert.equal(a.theoryScore, undefined);
  assert.deepEqual([a.score,b.score], [5,14/3]);
  assert.ok(a.pct > b.pct);
  assert.notEqual(gradeLabel(a), '完美');
  assert.equal(gradeLabel(a), '极品');
});

test('各转单项超高但其他项未满只能评为极品', () => {
  for (const turns of [0,1,2]) {
    const rate = score => dragon(100,score-200,100,100,{transmigration:turns});
    const limit = Math.round(rate(500).speciesMax*100);
    assert.notEqual(gradeLabel(rate(limit-1)), '完美');
    const peak = rate(limit + 30);
    assert.equal(gradeLabel(peak), '极品');
    assert.match(gradeTip(peak), /达成率/);
  }
});

test('1 级四项全 -2 评为孱弱，显示评级门槛', () => {
  const low = dragon(0, 0, 0, 0, { allocPoint: 0x16240e12 });
  assert.equal(gradeLabel(low), '孱弱');
  assert.match(gradeTip(low), /普通 ≥50%/);
});

test('累计裸属性以 1/2000 传递，83 级按原始增量评级，装备和展示精度不干扰', () => {
  const pet = {petId:999999, level:83, ylv:1, yhp:68, yatk:18, ydef:9, yquick:11,
    maxHp:950, atk:256, def:132, quick:156};
  const raw = '83,1,1760000,477233,246329,291100';
  const exact = petGrowth({...pet,growthData:raw});
  assert.equal(exact.score, 1014662/164000);
  assert.equal(exact.score.toFixed(2),'6.19');
  assert.equal(exact.grade.name,'卓越');
  assert.equal(petGrowth(pet).grade.name,'稀有');
  assert.deepEqual(petGrowth({...pet,growthData:raw,gearAtk:9,atk:265}),exact);
  const old = petGrowth({...pet,growthData:raw.replace('83,1,','83,0,')});
  assert.match(gradeTip(old),/旧档/);
  assert.equal(petGrowth({...pet,level:84,growthData:raw}).score,506/83);
});
