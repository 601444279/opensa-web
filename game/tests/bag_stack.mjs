import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
globalThis.document = { createElement: () => ({ style:{}, focus(){}, select(){} }) };
const { Panels } = await import('../src/ui/panels.ts');

test('右键堆叠物可拆分或确认整格丢弃，换格、切人、数量变化时不操作', () => {
  const ui = Object.create(Panels.prototype), actions = [];
  const item = {slot:13,name:'光滑的石',pile:8}, owner = {items:[]};
  owner.items[13] = item;
  ui.inv = {hidden:false};
  ui.status = owner;
  let opts, input;
  ui.popPick = (_, buttons, field) => { opts = buttons; input = field; return {dataset:{}}; };
  ui.onBagStack = (it, who, count) => {
    assert.equal(it, item);
    assert.equal(who, owner);
    actions.push(count);
  };
  const open = () => ui.confirmDrop(item, {}, true);
  open();
  opts[0][1]();
  assert.deepEqual([input.min, input.max], ['1','7']);
  input.valueAsNumber = 3;
  opts[0][1]();
  assert.deepEqual(actions,[3]);
  open(); opts[1][1]();
  assert.match(opts[1][0], /确认丢弃 ×8/);
  opts[0][1]();
  assert.deepEqual(actions,[3]);
  open(); opts[1][1]();
  item.pile = 4; opts[1][1]();
  item.pile = 8; ui.status = {items:owner.items}; opts[1][1]();
  ui.status = owner; owner.items[13] = {...item}; opts[1][1]();
  assert.deepEqual(actions,[3]);
  owner.items[13] = item;
  open(); opts[1][1](); opts[1][1]();
  assert.deepEqual(actions,[3,0]);
});
