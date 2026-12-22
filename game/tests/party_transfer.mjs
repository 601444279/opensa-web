import test from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../src/net/session.ts';
globalThis.location = { port: '5280' };
globalThis.window = {};
const { CompanionManager } = await import('../src/companion/manager.ts');

test('快速切换宠物只展示最后一次查询的骑乘资格，普通聊天不触发标记', () => {
  const s = new Session({}), sent = [], received = [];
  s.talk = text => sent.push(text);
  s.previewRiders(0, 2, n => received.push(n));
  s.previewRiders(2, 1, n => received.push(n));
  assert.deepEqual(sent, ['@ridefit 0 2 1', '@ridefit 2 1 2']);
  s.onTalk(-1, 'P|@RF 1 4', 0);
  s.onTalk(12, 'P|@RF 2 6', 0);
  s.onTalk(-1, 'P|@RF 2 9', 0);
  assert.deepEqual(received, [9]);
});

function setup() {
  const sent = [], session = new Session({});
  session.status.party = [null, { id: 412, name: '甲' }, null, { id: 318, name: '乙' }];
  session.status.pets = Array(5).fill({});
  session.status.items = Array(54).fill({});
  session.talk = text => { sent.push(text); session.onTalk(-1, 'P|@GV ok 0', 0); };
  const make = name => Object.assign(Object.create(CompanionManager.prototype), {
    host: { ownerSession: session, onChange() {}, onChat() {} }, save: { charName: name, displayName: name },
    online: true, comp: { status: { player: { ridePetNo: -1 }, pets: [], items: [] } },
  });
  const a = make('甲'), b = make('乙');
  a.comp.status.pets[2] = { name: '贝鲁伊卡' };
  a.comp.status.items[12] = { name: '衣服' };
  return { a, b, sent, session };
}

test('主角满宠满包，伙伴直转使用双方对象编号和实际格号', async () => {
  const { a, b, sent } = setup();
  assert.ok((await a.takePet(2, b)).ok);
  assert.ok((await a.takeItem(12, false, b)).ok);
  assert.deepEqual(sent, ['@passpet 412 318 2', '@passitem 412 318 12']);
});

test('目标满宠、忙碌、离队时不会误收回主角', async () => {
  const { a, b, sent, session } = setup();
  b.comp.status.pets = Array(5).fill({});
  assert.equal((await a.takePet(2, b)).ok, false);
  b.busy = true;
  assert.equal((await a.takeItem(12, false, b)).ok, false);
  b.busy = false;
  session.status.party[3] = null;
  assert.equal((await a.takeItem(12, false, b)).ok, false);
  assert.deepEqual(sent, []);
});
