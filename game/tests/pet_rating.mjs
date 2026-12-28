import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPetBase, petGrowth } from '../src/ui/petgrowth.ts';
import { levelBenchmark } from '../src/ui/pet_simulation.ts';
import data from '../src/data/encounter.json' with { type: 'json' };

test('异步评级共享同一等级段，乱序返回仍与同步公式一致，已评分直接复用', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => data }));
  await loadPetBase();
  const jobs = [];
  const prev = globalThis.Worker;
  globalThis.Worker = class {
    postMessage({ key, args }) {
      jobs.push(() => this.onmessage({ data: { key, scores: levelBenchmark(...args) } }));
    }
  };
  t.after(() => { if (prev) globalThis.Worker = prev; else delete globalThis.Worker; });
  const pet = { petId: 1, level: 42, ylv: 1, maxHp: 450, yhp: 50, yatk: 5, ydef: 3, yquick: 4, atk: 90, def: 80, quick: 65 };
  const pets = [pet, { ...pet, atk: 160 }, { ...pet, transmigration: 1 }];
  const expected = pets.map(p => levelBenchmark(data.pets.find(b => b.no === p.petId), p.transmigration ?? 0, 1, 42));
  const done = [];
  const results = pets.map((p,i) => petGrowth(p, () => done.push(i)));
  assert.equal(jobs.length, 2);
  assert.ok(results.every(r => r.pending && r.score != null && !r.grade));
  jobs.reverse().forEach(run => run());
  assert.deepEqual(done, [2,0,1]);
  results.forEach((r,i) => {
    assert.equal(r.pct, expected[i].filter(v => v < Math.round(r.score * 100)).length / 2000);
    assert.ok(r.grade && !r.pending);
    assert.deepEqual(petGrowth(pets[i], () => assert.fail('不应重复评级')), r);
  });
  assert.equal(jobs.length, 2);
});

test('后台计算失败时保留待评宠物，按同一公式补完', async () => {
  const pet = { petId: 1, level: 14, ylv: 1, maxHp: 155, yhp: 50, yatk: 5, ydef: 3, yquick: 4, atk: 31, def: 27, quick: 24 };
  const m = await import('../src/ui/petgrowth.ts?fallback');
  const fetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ json: async () => data });
    await m.loadPetBase();
  } finally { globalThis.fetch = fetch; }
  const result = await new Promise(resolve => m.petGrowth(pet, resolve));
  assert.deepEqual(result, petGrowth(pet));
});
