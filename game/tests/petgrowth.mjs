import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeLabel, gradeTip, loadPetBase, petGrowth, refGrowth, totalGrowth } from '../src/ui/petgrowth.ts';
import data from '../src/data/encounter.json' with { type: 'json' };

test.before(async () => {
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ json: async () => data });
    await loadPetBase();
  } finally { globalThis.fetch = orig; }
});

test('成长总分与同种排名不随血量改变', () => {
  const pet = { allocPoint: 0x18261014, petRank: 1, petId: 1, level: 21, ylv: 1, yhp: 50, yatk: 5, ydef: 3, yquick: 4, atk: 25, def: 23, quick: 34 };
  const a = petGrowth({ ...pet, maxHp: 150 });
  const b = petGrowth({ ...pet, maxHp: 400 });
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
  petId: 94, allocPoint: 0x18261014, petRank: 1, level: levels + 1, ylv: 1, maxHp: 500, atk, def, quick, ...extra,
});

test('1 级就按体腕耐速和成长档评先天资质，实际成长独立变化', () => {
  const first = dragon(0, 0, 0, 0);
  assert.deepEqual(first.theory, refGrowth(data.pets.find(p => p.no === 94)).avg);
  assert.equal(first.theoryScore, 4.68);
  assert.equal(first.growth, undefined);
  assert.equal(gradeLabel(first), first.grade.name);
  assert.match(gradeTip(first), /同种均值 4.68/);
  for (const [levels, atk, def, quick, score] of [[2,4,4,4,6],[12,28,16,13,4.75],[13,30,17,15,4.77],[100,200,200,100,5]]) {
    const pet = dragon(levels, atk, def, quick);
    assert.equal(pet.score, score);
    assert.equal(pet.grade, first.grade);
    assert.equal(pet.pct, first.pct);
    assert.deepEqual(pet.theory, first.theory);
  }
});

test('同转同模板共用基准，成长档和个体点数会改变资质', () => {
  const refs = new Set();
  for (const transmigration of [0, 1, 2]) {
    const a = dragon(0,0,0,0,{ transmigration });
    const b = dragon(0,0,0,0,{ transmigration, allocPoint: 0x1a281216 });
    const c = dragon(0,0,0,0,{ transmigration, petRank: 0 });
    assert.ok(c.theoryScore < a.theoryScore && a.theoryScore < b.theoryScore);
    assert.ok(c.pct <= a.pct && a.pct <= b.pct);
    assert.equal(a.ref, b.ref);
    refs.add(totalGrowth(a.ref.avg));
    if (transmigration) assert.match(gradeTip(a), /140 级/);
    else assert.equal(b.grade.name,'完美');
  }
  assert.equal(refs.size, 3);
});

test('旧服无成长点仍显示扬奇洛斯的实际成长，不按实测值冒充先天资质', () => {
  // 按 1 级起算反推与截图各项成长一致的初值。
  const pets = [
    { level: 93, maxHp: 945, atk: 223, def: 127, quick: 113, yhp: 56, yatk: 13, ydef: 7, yquick: 6 },
    { level: 94, maxHp: 1010, atk: 208, def: 139, quick: 120, yhp: 58, yatk: 12, ydef: 7, yquick: 7 },
  ];
  const rate = pet => petGrowth({ petId: 92, ylv: 1, transmigration: 0, ...pet });
  const [a, b] = pets.map(rate);
  assert.deepEqual([a.score, b.score], [4.75, 4.74]);
  assert.equal(a.grade, undefined);
  assert.equal(b.theory, undefined);
});

test('零转穷举资质，只有四项全满才是完美，转宠不套用零转上限', () => {
  for (const no of [1, 94, 122]) {
    const b = data.pets.find(p => p.no === no);
    const counts = {};
    const rate = (offset, turns = 0) => petGrowth({ petId: no, petRank: b.rank, level: 1,
      transmigration: turns, allocPoint: b.base.reduce((a, x, i) => a * 256 + x + offset[i], 0) });
    for (let n = 0; n < 625; n++) {
      const r = rate([0,1,2,3].map(i => Math.floor(n / 5 ** i) % 5 - 2));
      const name = gradeLabel(r);
      counts[name] = (counts[name] ?? 0) + 1;
      assert.equal(name === '完美', n === 624);
    }
    assert.deepEqual(counts, { 普通:247, 优秀:185, 稀有:123, 卓越:62, 极品:7, 完美:1 });
    const full = rate([2,2,2,2]), near = rate([1,2,2,2]);
    if (no === 122) assert.equal(full.theoryScore, near.theoryScore);
    assert.equal(gradeLabel(near), '极品');
    assert.match(gradeTip(full), /625/);
    for (const t of [1,2]) {
      const turned = rate([2,2,2,2], t);
      assert.notEqual(gradeLabel(turned), '完美');
      assert.match(gradeTip(turned), /2000/);
    }
  }
});
