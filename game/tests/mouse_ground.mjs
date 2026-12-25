import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { World, DIRS } = await import('../src/world/world.ts');
const { Panels } = await import('../src/ui/panels.ts');

test('右键八方向同步，停止寻路，不走路、不对话，空白和锁定时无效', () => {
  const w = new World(), sent = [], shown = [];
  w.map = { w: 21, h: 21, tiles: Array(441).fill(1) };
  w.self = { gx: 10, gy: 10, face: d => shown.push(d) };
  w.onTurn = d => sent.push(d);
  w.path = [3];
  w.pendingTalk = {};
  for (const [x,y] of DIRS) w.turnToGround({ x:640+(x+y)*32, y:(y-x)*24 });
  assert.deepEqual(w.path, []);
  assert.equal(w.pendingTalk, null);
  w.turnToGround({ x:640, y:0 });
  w.turnToGround({ x:-100, y:0 });
  w.frozen = true;
  w.turnToGround({ x:700, y:0 });
  w.frozen = false;
  w.actorAt = () => ({});
  w.turnToGround({ x:700, y:0 });
  assert.deepEqual(sent, [0,1,2,3,4,5,6,7]);
  assert.deepEqual(shown, sent);
  assert.deepEqual([w.self.gx,w.self.gy], [10,10]);
});

test('丢弃按原格和原角色确认，装备、换格、切人、关窗、取消都不发送', () => {
  const ui = Object.create(Panels.prototype), sent = [];
  const item = {slot:13,name:'测试道具'}, owner = { items: [] };
  owner.items[13] = item;
  ui.inv = {hidden:false};
  ui.status = owner;
  let opts;
  ui.popPick = (_, buttons) => { opts = buttons; return { dataset:{} }; };
  ui.onDropItem = (slot, source) => { assert.equal(source, owner); sent.push(slot); };
  ui.confirmDrop({slot:1}, {});
  assert.equal(opts, undefined);
  ui.confirmDrop(item, {});
  opts[1][1]();
  ui.status = {items:owner.items};
  opts[0][1]();
  ui.status = owner;
  ui.inv.hidden = true;
  opts[0][1]();
  ui.inv.hidden = false;
  owner.items[13] = {...item};
  opts[0][1]();
  assert.deepEqual(sent, []);
  ui.confirmDrop(owner.items[13], {});
  opts[0][1]();
  assert.deepEqual(sent, [13]);
});
