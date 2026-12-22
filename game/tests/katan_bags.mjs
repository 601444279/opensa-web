import assert from 'node:assert/strict';
import test from 'node:test';
import { MISSING_QUESTS } from '../src/ui/quest_missing.ts';
import { bagSlots, category } from '../src/ui/bag_view.ts';

test('卡坦凭戒指续办，佩戴时先提示卸下，完成后才进入重复轮', () => {
  const first = MISSING_QUESTS.find(q => q.id === 'm35');
  const repeat = MISSING_QUESTS.find(q => q.id === 'm35repeat');
  const c = { end: () => false, now: () => false, compHas: () => '', has: () => false, pets: [] };
  assert.equal(first.state(c).kind, 'todo');
  c.equipped = () => true;
  assert.match(first.state(c).step.text, /卸到背包/);
  c.equipped = () => false;
  c.has = n => n === '火难的戒指';
  c.pets = [{ name: '加克拉', level: 27 }, { name: '克邦凯斯', level: 24 }];
  assert.equal(first.state(c).step.text, '收集 25 级以上的克邦凯斯');
  c.pets[1].level++;
  assert.match(first.state(c).step.text, /领修宝/);
  assert.equal(repeat.state(c).kind, 'locked');
  c.end = () => true;
  assert.equal(first.state(c).kind, 'done');
  assert.match(repeat.state(c).step.text, /霍尔克、克克洛斯/);
});

test('背包先列任务证明，按类别返回原格号，排除穿戴栏', () => {
  const items = [];
  items[3] = { name: '头盔', type: 0 };
  items[11] = { name: '老鼠的牙', type: 30 };
  items[16] = { name: '火难的戒指', type: 11 };
  items[23] = { name: '石斧', type: 1 };
  assert.equal(category(items[16]), 0);
  assert.deepEqual(bagSlots(items).slice(0, 3), [16, 23, 11]);
});

test('乌力王委托结算后归档，三转才提示领宠，补签优先且不重复', () => {
  const quest = MISSING_QUESTS.find(q => q.id === 'm170');
  const claim = MISSING_QUESTS.find(q => q.id === 'm170claim');
  const flags = new Set([170, 202]);
  const c = { end: n => flags.has(n), trans: 0 };
  for (c.trans of [0, 1, 2]) {
    assert.equal(quest.state(c).kind, 'done');
    assert.equal(claim.state(c).kind, 'locked');
  }
  flags.add(204);
  assert.match(claim.state(c).step.text, /三等签/);
  flags.add(205);
  assert.equal(claim.state(c).kind, 'locked');
  for (c.trans of [3, 6]) {
    assert.equal(quest.state(c).kind, 'done');
    assert.match(claim.state(c).step.text, /领乌力王/);
  }
  flags.add(203);
  assert.equal(claim.state(c).kind, 'locked');
  assert.match(quest.state(c).reward, /1 级乌力王/);
});
