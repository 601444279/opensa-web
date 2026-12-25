import test from 'node:test';
import assert from 'node:assert/strict';
import book from '../src/data/craft.json' with { type: 'json' };
globalThis.window = {};
globalThis.location = { port: '5280' };
const { StatusStore } = await import('../src/net/status.ts');
const { artisans, eligible, plans, craftOutcome } = await import('../src/ui/craft.ts');
const item = (id, slot, type = 16, pile = 1) => ({
  flags: ((id + 1) << 11) | 2,
  slot,
  type,
  pile,
  name: book.materials[id][0],
});

test('未发现的料理隐藏效果，按角色和实得编号点亮', () => {
  const s = new StatusStore(String);
  const bag = [item(12050, 9, 20), item(12206, 10, 20)];
  const before = plans(book, 201, bag, s.dishes);
  assert.equal(before.length, 417);
  assert(before.every((r) => !r.known && !r.memo && r.category === '未点亮'));
  assert(before.find((r) => r.id === 12584).ready);
  s.apply('DISH|12584');
  const after = plans(book, 201, [], s.dishes);
  assert.deepEqual(
    after.filter((r) => r.known).map((r) => r.id),
    [12584]
  );
  assert.match(after.find((r) => r.id === 12584).memo, /耐50/);
  s.apply('DISH');
  assert.equal(s.dishes.size, 0);
});
test('加工、料理分开校验宠物、技能、邮件状态、背包格', () => {
  const s = new StatusStore(String);
  s.pets[0] = { name: '乌力' };
  s.petSkills[0] = [{ id: 200, slot: 3, field: 2 }];
  assert.equal(artisans(s, 201).length, 0);
  assert.equal(artisans(s, 200)[0].slot, 3);
  s.petState[0] = 4;
  assert.equal(artisans(s, 200).length, 0);
  assert(!eligible(item(11846, 8), 200));
  assert(!eligible(item(12050, 9, 20), 200));
  assert(!eligible(item(11846, 9), 201));
});
test('加工宠装匹配具体档位，缺料和同叠回料正确', () => {
  const bag = [item(11846, 9), item(11826, 10), item(11836, 11)];
  const gear = plans(book, 200, bag);
  assert.equal(gear.length, 8380);
  assert.deepEqual(gear.find((r) => r.id === 27001).picked, bag);
  assert.equal(plans(book, 200, bag.slice(1)).find((r) => r.id === 27001).missing, 1);
  const stone = item(11800, 9, 16, 3),
    pad = Array(9).fill(null);
  assert.match(craftOutcome([...pad, stone], [stone, stone], [...pad, { ...stone, pile: 2 }], 1), /长青苔的石/);
});
test('材料引用和地点有效，料理图鉴位覆盖所有配方', () => {
  const extras = [
    1230, 1293, 1294, 2174, 2175, 2387, 2851, 13109, 13110, 13111, 13112, 13113, 20666, 20667, 21115, 21116, 21117,
    21174,
  ];
  for (const [id, , , type, memo, keys] of book.recipes) {
    if (type === 20) assert(memo && ((id >= 12500 && id < 12930) || extras.includes(id)));
    assert(keys.length >= 2);
    for (const k of keys) for (const m of book.needs[k][2]) assert(book.materials[m]);
  }
  for (const [, , places] of Object.values(book.materials))
    for (const [fl, x, y, name, kind] of places) {
      if (kind === 4) assert(fl === 0 && name === '宠物精炼');
      else if (kind === 3) assert(fl === 0 && x === 0 && y === 0 && name.includes('集市'));
      else assert(fl > 0 && x >= 0 && y >= 0 && name);
    }
});

test('肉类食谱优先用普通肉，原有特殊肉仍能投料', () => {
  for (const [id, meat, rare] of [[12732, 1234, 13103], [12738, 1235, 13105], [12834, 1236, 13107]]) {
    const keys = book.recipes.find((r) => r[0] === id)[5];
    const bag = keys.map((k, i) => item(book.needs[k][2][0], 9 + i, 20));
    const plan = (items) => plans(book, 201, items).find((r) => r.id === id);
    const special = item(rare, 16, 20);
    assert.deepEqual(plan([special, ...bag]).picked, bag);
    const rest = bag.filter((it) => it.flags >>> 11 !== meat + 1);
    assert.equal(plan(rest).missing, 1);
    assert(plan([...rest, special]).ready);
  }
});
test('酩酊草和水龙的皮有可导航来源，集市只提示随机出售', () => {
  assert.deepEqual(book.materials[11968][2][0].slice(0, 3), [1000, 117, 101]);
  assert(book.materials[3190][2].some(([fl, , , , kind]) => fl === 20801 && kind === 1));
  for (const id of [1240, 1241, 1242]) assert.equal(book.materials[id][2][0][4], 3);
});
test('烤贝和过滤水按食材成分配炭，不混用加工用的贝壳和属性水', () => {
  for (const [id, ingredient, coal, value] of [
    [12824, 12194, 12210, 12],
    [12825, 12195, 12211, 29],
    [12826, 12196, 12212, 79],
    [12851, 12206, 12210, 7],
  ]) {
    const bag = [item(ingredient, 9, 20), item(coal, 10, 20)];
    const recipe = plans(book, 201, bag).find((r) => r.id === id);
    assert.deepEqual(recipe.lines.map((l) => [l.atom, l.value]), [
      [id === 12851 ? '饮用水' : '贝', value],
      ['碳火', value],
    ]);
    assert(recipe.ready);
    assert.deepEqual(recipe.picked, bag);
    assert(book.materials[ingredient][2].length && book.materials[coal][2].length);
    assert(!plans(book, 201, [item(ingredient, 9, 16), bag[1]]).find((r) => r.id === id).ready);
  }
});
