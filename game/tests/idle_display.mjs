import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hostname: '127.0.0.1', port: '5180' };
globalThis.window = { setInterval, addEventListener() {} };
globalThis.document = Object.assign(new EventTarget(), { createElement: () => ({}), body: { appendChild() {} } });
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'MacIntel' }, configurable: true });
let held = 0, stream;
globalThis.EventSource = class {
  static CLOSED = 2;
  readyState = 1;
  constructor(url) { stream = this; assert.equal(url, '/idle-display'); held++; }
  close() { held--; }
};
const { idle } = await import('../src/ui/idle.ts');
const world = { tile: () => ({ floor: 100, x: 10, y: 10 }), walkable: () => true,
  canEncounter: async () => true, prepareItems: async () => true, busy: () => true };
const status = { player: { hp: 100 }, items: [], pets: [], magics: [], battlePet: -1 };

test('原地遇敌成功后才常亮，反复开关、自动停手和断线只释放自己的锁', async t => {
  t.after(() => idle.stop(''));
  idle.attach({ world, status, say() {}, inBattle: () => false });
  await idle.start();
  await idle.start();
  assert.equal(held, 1);
  idle.onUserMove();
  idle.stop('');
  assert.equal(held, 0);
  await idle.start();
  idle.onWindow('交易');
  assert.equal(held, 0);
  let resolve;
  world.prepareItems = () => new Promise(r => { resolve = r; });
  const starting = idle.start();
  await Promise.resolve();
  idle.stop('');
  resolve(true);
  await starting;
  assert.equal(idle.on, false);
  assert.equal(held, 0);
});

test('切回页面时恢复丢失的锁，停止后迟到的授权立即释放', async t => {
  t.after(() => { idle.stop(''); delete navigator.wakeLock; });
  let grant, requests = 0, released = 0;
  navigator.wakeLock = { request: () => { requests++; return new Promise(r => { grant = r; }); } };
  const change = () => document.dispatchEvent(new Event('visibilitychange'));
  idle.attach({ world: {...world, prepareItems: async () => true}, status, say() {}, inBattle: () => false });
  await idle.start();
  const lock = {released:false, release(){ this.released = true; released++; }};
  grant(lock);
  await new Promise(r => setImmediate(r));
  document.hidden = true;
  lock.released = true;
  const old = stream;
  old.readyState = EventSource.CLOSED;
  change();
  assert.notEqual(stream, old);
  assert.equal(held, 1);
  assert.equal(requests, 1);
  document.hidden = false;
  change(); change();
  assert.equal(requests, 2);
  idle.stop('');
  grant({...lock, released:false});
  await new Promise(r => setImmediate(r));
  change();
  assert.equal(released, 1);
  assert.equal(held, 0);
  assert.equal(requests, 2);
});

test('首次开原地遇敌、等归队、晚归补血期间都不走动也不请求开战', async t => {
  const { afterBattleHeal } = await import('../src/ui/quick_heal.ts');
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  t.after(() => idle.stop(''));
  const calls = [];
  const w = {...world, prepareItems:async()=>true,busy:()=>false,stayEncount:()=>calls.push('开战'),walkTo:()=>calls.push('走动')};
  idle.attach({world:w,status,say(){},inBattle:()=>false});
  const schedule = afterBattleHeal(()=>true,()=>false,()=>calls.push('补血'));
  schedule(true);
  await idle.start();
  idle.step();
  assert.deepEqual(calls,[]);
  let waiting = true;
  idle.onBattleEnd(()=>waiting);
  t.mock.timers.tick(6500);
  idle.step();
  assert.deepEqual(calls,['补血']);
  waiting = false;
  schedule(false);
  idle.step();
  assert.deepEqual(calls,['补血']);
  t.mock.timers.tick(500);
  idle.step();
  assert.deepEqual(calls,['补血','补血','开战','走动']);
});
