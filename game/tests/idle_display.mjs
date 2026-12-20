import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hostname: '127.0.0.1', port: '5180' };
globalThis.window = { setInterval, addEventListener() {} };
globalThis.document = { createElement: () => ({}), body: { appendChild() {} } };
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'MacIntel' }, configurable: true });
let held = 0;
globalThis.EventSource = class {
  constructor(url) { assert.equal(url, '/idle-display'); held++; }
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
