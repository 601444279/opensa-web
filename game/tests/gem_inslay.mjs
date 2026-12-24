import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = {
  documentElement: { classList: { contains: () => false } },
  createElement: () => ({ style: {}, classList: { add() {}, toggle() {} }, append() {}, replaceChildren() {}, add() {} }),
  getElementById: () => null,
};
globalThis.location = { port: '5280' };

const {
  INSLAY_SKILL_ID,
  isInslaySkill,
  isCraftSkill,
  canSubmitCraft,
  summarizeCraftResult,
} = await import('../src/ui/panels.ts');

function bag(entries) {
  const items = new Array(24).fill(null);
  for (const [slot, item] of entries) items[slot] = { slot, pile: 1, memo: '', ...item };
  return items;
}

test('识别 572 镶宝石为平时可用的镶嵌入口，不误触战斗技能', () => {
  assert.equal(isInslaySkill({ id: INSLAY_SKILL_ID, name: '镶宝石', field: 2 }), true);
  assert.equal(isCraftSkill({ id: INSLAY_SKILL_ID, name: '镶宝石', field: 2 }), true);
  assert.equal(isInslaySkill({ id: INSLAY_SKILL_ID, name: '镶宝石', field: 1 }), false);
  assert.equal(isInslaySkill({ id: 200, name: '加工', field: 2 }), false);
  assert.equal(isCraftSkill({ id: 200, name: '加工', field: 2 }), true);
  assert.equal(isCraftSkill({ id: 10, name: '背水一战', field: 1 }), false);
});

test('镶宝石选品保护：普通物品不可重复提交', () => {
  const items = bag([
    [9, { name: '铜铠3', pile: 1 }],
    [10, { name: '红宝石', pile: 1 }],
    [11, { name: '蓝宝石', pile: 1 }],
    [12, { name: '绿宝石', pile: 1 }],
    [13, { name: '黄宝石', pile: 1 }],
    [14, { name: '堆叠矿石', pile: 3 }],
  ]);

  assert.equal(canSubmitCraft('inslay', [9], items), false);
  assert.equal(canSubmitCraft('inslay', [9, 10], items), true);
  assert.equal(canSubmitCraft('inslay', [9, 10, 11, 12], items), true);
  assert.equal(canSubmitCraft('inslay', [9, 10, 11, 12, 13], items), false);
  assert.equal(canSubmitCraft('inslay', [9, 9], items), false);
  assert.equal(canSubmitCraft('inslay', [9, 14], items), false);
  assert.equal(canSubmitCraft('inslay', [0, 10], items), false);

  // 普通加工仍允许同一堆叠格选多件
  assert.equal(canSubmitCraft('merge', [14, 14], items), true);
});

test('镶宝石结果反馈对比装备 memo 变化并列出消耗宝石', () => {
  const before = bag([
    [9, { name: '铜铠3', memo: '防+50' }],
    [10, { name: '红宝石', memo: '红宝石的成份1' }],
  ]).map(x => x ? { name: x.name, n: x.pile, memo: x.memo } : null);

  const after = bag([
    [9, { name: '铜铠3', memo: '攻+16 防+50 敏+0 HP+0 MP+0 伤+0 吸+0 ' }],
  ]);

  const okMsg = summarizeCraftResult('inslay', 1, before, after);
  assert.match(okMsg, /镶嵌完成（铜铠3）/);
  assert.match(okMsg, /用掉了 红宝石/);

  const failMsg = summarizeCraftResult('inslay', 0, before, after);
  assert.match(failMsg, /没有镶成/);
  assert.match(failMsg, /精工装备/);
});

test('修复限平时，必须提交两个不同格的背包物品',()=>{
  assert.equal(isCraftSkill({id:540,name:'修复',field:2}),true);
  assert.equal(isCraftSkill({id:540,name:'修复',field:1}),false);
  const items = Array(20).fill(null);
  items[10] = {pile:1}; items[11] = {pile:1}; items[12] = {pile:2};
  assert.ok(canSubmitCraft('repair',[10,11],items));
  for (const slots of [[10],[10,10],[10,12],[10,11,12],[0,11],[10,13]])
    assert.equal(canSubmitCraft('repair',slots,items),false);
});

test('同一叠最多镶三颗，不能超量、只选宝石或重复提交修复材料', () => {
  const items = bag([
    [9, { type: 7, name: '铜铠1' }],
    [10, { type: 22, name: '红宝石', pile: 2 }],
    [11, { type: 16, name: '修复之石', pile: 4 }],
    [12, { type: 22, name: '蓝宝石', pile: 20 }],
  ]);
  assert.ok(canSubmitCraft('inslay', [9, 10, 10], items));
  assert.ok(canSubmitCraft('inslay', [9, 12, 12, 12], items));
  for (const slots of [[9, 10, 10, 10], [10, 10], [9, 12, 12, 12, 12], [9, 11]])
    assert.equal(canSubmitCraft('inslay', slots, items), false);
  assert.ok(canSubmitCraft('repair', [9, 11], items));
  assert.equal(canSubmitCraft('repair', [11, 11], items), false);
});
