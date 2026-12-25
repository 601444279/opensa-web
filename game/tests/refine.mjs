import test from 'node:test';
import assert from 'node:assert/strict';
import rows from '../src/data/refine.json' with { type: 'json' };
import crafts from '../src/data/craft.json' with { type: 'json' };

globalThis.window = {};
globalThis.location = { port: '5280' };
const { StatusStore } = await import('../src/net/status.ts');
const { artisans, eligible, plans, craftOutcome } = await import('../src/ui/craft.ts');
const { baseGrade, learners, refineHint, refinement } = await import('../src/ui/refine.ts');
const { category } = await import('../src/ui/bag_view.ts');
const index = refinement(rows);
const item = (id, slot, pile = 1) => ({
  slot, pile, type: 16, name: index.byId.get(id)?.[1] ?? '技能书', flags: ((id + 1) << 11) | 2,
});

test('14 类材料各有 19 条升阶配方，加工来源能打开精炼目标', () => {
  assert.equal(index.byId.size, 14 * 20);
  assert.equal(index.targets.size, 14 * 19);
  const atoms = new Set(rows.map((r) => r[3]));
  assert.equal(atoms.size, 14);
  for (const atom of atoms) {
    const levels = rows.filter((r) => r[3] === atom).map((r) => r[4]);
    assert.deepEqual(levels, Array.from({ length: 20 }, (_, i) => i + 1));
  }
  for (const [id, [, , places]] of Object.entries(crafts.materials)) {
    assert.equal(places.some((p) => p[4] === 4), index.targets.has(Number(id)), id);
  }
});

test('配方取同成分相邻档两件，支持同格堆叠与分格', () => {
  const stone = item(3007, 9, 2);
  const target = (bag) => plans(index.book, 202, bag).find((p) => p.id === 3008);
  assert(!index.targets.has(11800));
  assert.equal(target([stone]).category, '石');
  assert.deepEqual(target([stone]).picked, [stone, stone]);
  assert(target([item(3007, 9), item(3007, 10)]).ready);
  assert(!target([item(3007, 8), item(3007, 10)]).ready);
  assert(!target([item(3006, 9), item(3007, 10)]).ready);
  assert(!target([item(3007, 9), item(3015, 10)]).ready);
});

test('自由精炼允许混档，拒绝混成分、杂物、超量和全满级', () => {
  assert.equal(refineHint(index, [3006, 3007, 3008, 3008, 3014]), '');
  assert.equal(baseGrade(index, [3006, 3007, 3008, 3008, 3014]), 14);
  for (const ids of [[], [3006], [3006, 3015], [3006, 27003], Array(6).fill(3006), [3014, 3014]])
    assert(refineHint(index, ids));
  assert(!eligible({ ...item(3006, 9), type: 20 }, 202));
});

test('未升阶返一件与升阶得到新材料分开显示', () => {
  const stone = item(3007, 9, 3);
  const pad = Array(9).fill(null);
  const result = (after) => craftOutcome([...pad, stone], [stone, stone], [...pad, ...after], 1, index);
  assert.match(result([item(3007, 9, 2)]), /未升阶.*精炼之石2/);
  assert.match(result([item(3007, 9), item(3008, 10)]), /精炼成功.*精炼之石3/);
});

test('精炼书只给有空位、未学且未送信的随身宠物，技能书不入锅', () => {
  const s = new StatusStore(String);
  s.pets = ['乌力', '石龟', '山猪', '水龙', null].map((name) => name && { name, maxSkill: 1 });
  s.petState[3] = 4;
  s.petSkills[0] = [{ id: 200, slot: 0, field: 2 }];
  s.petSkills[2] = [{ id: 202, slot: 0, field: 2 }];
  assert.deepEqual(learners(s), [['石龟', 2]]);
  assert.deepEqual(artisans(s, 202), [{ pet: 2, slot: 0, name: '山猪' }]);
  for (const id of [27101, 27102]) {
    const book = { ...item(id, 9), type: 20 };
    assert(!eligible(book, 201));
    assert.equal(category(book), 0);
  }
});

test('鉴定熟练度按角色和成分解析，未学和刚学区分', () => {
  const s = new StatusStore(String);
  assert.equal(s.apply('REFINE|0|-1|-1|60|-1|-1|-1|-1|-1|-1|-1|-1|-1|100'), 'REFINE');
  assert.equal(s.appraisal.石, 0);
  assert.equal(s.appraisal.木, -1);
  assert.equal(s.appraisal.牙, 60);
  assert.equal(s.appraisal.水晶, 100);
  assert.equal(new StatusStore(String).appraisal.石, undefined);
});
