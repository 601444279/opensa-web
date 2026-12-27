import assert from 'node:assert/strict';
import test from 'node:test';
import { equipBlockReason, setInfo, hasSet, itemProfession, itemLabel, setName } from '../src/ui/equipment_sets.ts';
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
test('撤下的套件不再显示，多套凑满三件同时生效，未穿部件不加成', () => {
  const items = gear('盖洛亚兜', '盖洛亚铠', '盖洛亚棍棒', '魔魂兜', '魔魂手环A', '魔魂鞋A');
  for (const name of ['褐那腰带LV4', '碧华之盾LV5', '洛炎手套LV4', '温特之靴LV5'])
    assert.equal(setInfo(name, items), undefined);
  assert.equal(setInfo('盖洛亚兜', items).status, '已生效');
  assert.ok(setInfo('盖洛亚兜', items).bonuses.every(p => p.active));
  assert.equal(setInfo('魔魂兜', items).status, '已生效');
  const parts = setInfo('魔魂兜', items).bonuses;
  assert.equal(parts.filter(p => p.active).length, 3);
  assert.equal(parts.find(p => p.text === '每回合回血20').active, false);
});
test('每个有属性的套装都能通过任一部件查看全部有效加成', () => {
  for (const {parts} of sets) for (const {name,gfx} of parts) {
    assert.equal(hasSet(name), parts.some(p => p.code));
    assert.ok(gfx > 0);
    if (!hasSet(name)) continue;
    const info = setInfo(name, []);
    assert.ok(info.parts.every(p => typeof p.bonus === 'string' && p.bonusActive === false));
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

test('尖牙与巨石不能混穿凑数，战士盾和战士靴不属于巨石', () => {
  for (const [name, count, defense] of [['尖牙', 6, 30], ['巨石', 8, 10]]) {
    const armor = name + '之铠', boots = name + '之靴', belt = name + '腰带';
    const info = setInfo(boots, gear(armor, boots, belt));
    assert.equal(info.title, name + '套装（白狼勇士专属）');
    assert.equal(info.parts.length, count);
    assert.ok(info.parts.every(p => p.part.startsWith(name)));
    assert.deepEqual(info.bonuses, [{text: '防御+' + defense, active: true}]);
    for (const mixed of [[armor, boots, name === '巨石' ? '尖牙腰带' : '巨石腰带'], [armor, '战士盾', '战士靴']])
      assert.ok(!setInfo(armor, gear(...mixed)).bonuses.some(b => b.active));
  }
  assert.ok(!setInfo('朱雀兜', []).parts.some(p => p.part === '龙头霸主斧'));
  assert.ok(sets.find(s => s.name === '青龙').parts.some(p => p.name === '龙头霸主斧'));
});

test('魔魂套装区分穿戴、背包与未获得，穿卸时更新件数和生效提示', () => {
  const items = gear('魔魂铠', '魔魂手环A', ...Array(7), '魔魂兜', '魔魂枪', '魔魂铠');
  const view = () => setInfo('魔魂枪', items);
  const { parts, count, required, status } = view();
  assert.deepEqual([count, required, status], [2, 3, '还差 1 件']);
  assert.deepEqual(parts.filter(p => p.equipped).map(p => p.part), ['魔魂铠', '魔魂手环A']);
  assert.deepEqual(parts.filter(p => p.owned && !p.equipped).map(p => p.part), ['魔魂枪', '魔魂兜']);
  assert.equal(parts.filter(p => !p.owned).length, 5);
  items[2] = items[9]; items[9] = null;
  assert.equal(view().count, 3);
  assert.equal(view().status, '已生效');
  items[9] = items[2]; items[2] = null;
  assert.equal(view().status, '还差 1 件');
});

test('有职业限制的装备与套装显示所属职业，无限制不显示', () => {
  assert.equal(itemProfession('尖牙石盾'), '白狼勇士');
  assert.equal(itemLabel('尖牙石盾'), '尖牙石盾（白狼勇士专属）');
  assert.equal(setName('尖牙石盾'), '尖牙套装（白狼勇士专属）');
  assert.equal(itemLabel('枯骨之杖'), '枯骨之杖（暗灵法师专属）');
  assert.equal(setName('枯骨之杖'), '枯骨套装（暗灵法师专属）');
  assert.equal(itemLabel('龙鳞战弓'), '龙鳞战弓（追猎者专属）');
  assert.equal(setName('龙鳞战弓'), '龙鳞套装（追猎者专属）');
  // 非套装职业装备同样显示所属职业
  assert.equal(itemLabel('天狼巨斧'), '天狼巨斧（白狼勇士专属）');
  assert.equal(itemLabel('梦魔之杖'), '梦魔之杖（暗灵法师专属）');
  assert.equal(itemLabel('青藤炎弓'), '青藤炎弓（追猎者专属）');
  // 无职业限制的装备与套装不加职业后缀
  assert.equal(itemProfession('盖洛亚兜'), '');
  assert.equal(itemLabel('盖洛亚兜'), '盖洛亚兜');
  assert.equal(setName('盖洛亚兜'), '盖洛亚套装');
  assert.equal(itemLabel('普通木棒'), '普通木棒');
});

test('职业不符提示所需职业，符合时仍检查等级', () => {
  for (const [job, name, label] of [[1, '巨熊头盔', '白狼勇士'], [2, '枯骨之杖', '暗灵法师'], [3, '龙鳞战弓', '追猎者']]) {
    const item = { name, level: 80 };
    for (const cls of [0, 1, 2, 3])
      assert.equal(equipBlockReason(item, cls, 80), cls === job ? '' : `职业不符，仅${label}可装备`);
    assert.equal(equipBlockReason(item, job, 79), '要 80 级才能装');
  }
  assert.equal(equipBlockReason({ name: '普通木棒', level: 1 }, 0, 1), '');
});
