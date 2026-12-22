import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPetBase, petGrowth, refGrowth, totalGrowth } from '../src/ui/petgrowth.ts';
import data from '../src/data/encounter.json' with { type: 'json' };

test('成长总分与同种排名不随血量改变', async () => {
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ json: async () => data });
    await loadPetBase();
  } finally { globalThis.fetch = orig; }
  const pet = { petId: 1, level: 21, ylv: 1, yhp: 50, yatk: 5, ydef: 3, yquick: 4, atk: 25, def: 23, quick: 34 };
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
