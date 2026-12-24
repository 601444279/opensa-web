import assert from 'node:assert/strict';
import test from 'node:test';
import { setInfo, hasSet } from '../src/ui/equipment_sets.ts';
import sets from '../src/data/equipment_sets.json' with { type: 'json' };

const gear = (...names) => names.map(name => name ? { name } : null);
test('单件可预览，背包不计入穿戴，三件开启对应属性', () => {
  const names = ['盖洛亚兜', '盖洛亚铠', '盖洛亚棍棒'];
  const bag = setInfo(names[0], gear(...Array(9), names[0]));
  assert.equal(bag.title, '盖洛亚套装');
  assert.deepEqual(bag.parts.map(p => p.owned), [true, false, false]);
  assert.deepEqual(bag.bonuses.map(p => p.text), ['敏捷+40', '每回合回血30', '攻击+40']);
  assert.ok(!bag.bonuses.some(p => p.active));
  assert.ok(setInfo(names[0], gear(...names)).bonuses.every(p => p.active));
  assert.equal(setInfo('普通木棒', []), undefined);
});
test('同名不同等级分开计算，仅首套生效，未穿的部件不加成', () => {
  const items = gear('盖洛亚兜', '盖洛亚铠', '盖洛亚棍棒', '褐那腰带LV4', '褐那之靴LV4', '褐那手套LV4');
  assert.ok(!setInfo('褐那腰带LV4', items).bonuses.some(p => p.active));
  assert.ok(!setInfo('褐那腰带LV5', items).parts.some(p => p.owned));
  const parts = setInfo('褐那腰带LV4', items.slice(3)).bonuses;
  assert.equal(parts.filter(p => p.active).length, 3);
  assert.equal(parts.find(p => p.text === '每回合回血80').active, false);
});
test('每个有属性的套装都能通过任一部件查看全部有效加成', () => {
  for (const {parts} of sets) for (const {name,gfx} of parts) {
    assert.equal(hasSet(name), parts.some(p => p.code));
    assert.ok(gfx > 0);
    if (!hasSet(name)) continue;
    const info = setInfo(name, []);
    assert.ok(info.parts.every(p => !('bonus' in p)));
    assert.equal(info.bonuses.length, new Set(parts.map(p => p.code).filter(Boolean)).size);
    assert.ok(info.bonuses.every(p => p.text));
  }
});
test('莫奇套装统一预览隐藏回气，魔魂同类效果不重复', () => {
  assert.deepEqual(setInfo('莫奇防具', []).bonuses.map(b => b.text), ['攻击+10%', '每回合回气10']);
  assert.equal(setInfo('魔魂枪', []).bonuses.filter(b => b.text === '攻击+10').length, 1);
});

test('莫奇三件已拥有但未穿齐时效果灰显，穿齐后才亮起', () => {
  const items = gear('莫奇防具', null, '莫奇爪', ...Array(6), '莫奇服');
  const view = () => setInfo('莫奇爪', items);
  assert.ok(view().parts.every(p => p.owned));
  assert.ok(view().bonuses.every(b => !b.active));
  items[1] = items.pop();
  assert.ok(view().bonuses.every(b => b.active));
});
