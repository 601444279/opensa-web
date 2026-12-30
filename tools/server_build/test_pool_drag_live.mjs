// Run via test_session.py. Verifies pool item drag-sorting for both deposit (bag) and draw (storage).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { poolPage } from '../../game/src/ui/item_pool.ts';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session, WIN } = await import('../../game/src/net/session.ts');

const id = 'pl' + crypto.randomUUID().slice(0, 6);
const pw = crypto.randomUUID().slice(0, 10);
const sessions = [];

function createWaiter() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

async function open(user) {
  let waiter = null;
  const s = new Session({
    onWindow: w => {
      if (w.seqno < 0) { s.windowReply(w, 1, ''); return; }
      if (waiter) { const r = waiter; waiter = null; r(w); }
    },
  });
  s.nextWin = (ms = 4000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiter = null; reject(new Error('window timeout')); }, ms);
    waiter = w => { clearTimeout(timer); resolve(w); };
  });
  sessions.push(s);
  await s.enter('ws://127.0.0.1:5275', user, pw, user);
  await wait(600);
  return s;
}

async function close() {
  for (const s of sessions.splice(0)) s.close();
  await wait(1800);
}

try {
  await open(id);
  await close();
  const file = fs.globSync(root + '/saac/char/*/' + id + '.0.char')[0];
  assert(file, 'char file created');
  const fields = fs.readFileSync(file, 'latin1').split('\\n');
  for (const [key, value] of Object.entries({ fl: 1009, x: 14, y: 14, gld: 5000 })) {
    const j = fields.findIndex(l => l.startsWith(key + '='));
    if (j >= 0) fields[j] = key + '=' + value;
    else fields.splice(fields.length - 1, 0, key + '=' + value);
  }
  const addItem = (slot, itemId, name, code) => {
    const key = 'item' + slot + '=';
    const line = `${key}id=${itemId}\\zna=${name}\\zsn=${name}\\zen=${name}\\zucode=${code}`;
    const idx = fields.findIndex(l => l.startsWith(key));
    if (idx >= 0) fields[idx] = line;
    else fields.splice(fields.length - 1, 0, line);
  };
  addItem(9, 1238, 'ItemA', 'testA01');
  addItem(10, 1238, 'ItemB', 'testB02');
  fs.writeFileSync(file, fields.join('\\n'), 'latin1');

  const s = await open(id);
  assert.equal(s.status.items[9]?.name, 'ItemA');
  assert.equal(s.status.items[10]?.name, 'ItemB');

  // Talk to poolitemshop NPC at (14, 13) from (14, 14): dir 0 (up-right? try looking at NPC dir 0..7)
  // In SA isometric coords: (14,14) -> (14,13) is dy=-1, dx=0 => dir 0 (north-east? wait: DIRS[0]=[0,-1]!)
  const wStartPromise = s.nextWin();
  s.look(0);
  let wStart;
  try { wStart = await wStartPromise; } catch {
    const p2 = s.nextWin();
    s.talk('hi');
    wStart = await p2;
  }
  assert.equal(wStart.type, WIN.SELECT, 'pool shop menu opened');

  // 1. Open Deposit (寄放)
  let p = s.nextWin();
  s.windowReply(wStart, 0, '1');
  let wPool = await p;
  assert.equal(wPool.type, WIN.POOLMAIN);
  let page = poolPage(wPool.text, 0);
  assert.equal(page.draw, false);
  assert(page.bagCap >= 15, 'bagCap reported: ' + page.bagCap);
  assert.equal(page.cells[0].item?.name, 'ItemA');
  assert.equal(page.cells[0].slot, 10);
  assert.equal(page.cells[1].item?.name, 'ItemB');
  assert.equal(page.cells[1].slot, 11);
  assert.equal(page.cells[4].item, null);
  assert.equal(page.cells[4].slot, 14);
  assert.equal(page.cells[4].acceptsDrop, true);

  // Wrong token must be rejected without moving items
  p = s.nextWin();
  s.windowReply(wPool, 0, `sort:10@999999:14@-1:0`);
  wPool = await p;
  page = poolPage(wPool.text, 0);
  assert.equal(page.cells[0].item?.name, 'ItemA');
  assert.equal(page.cells[4].item, null);

  // Drag ItemA (slot 10) to empty slot 14 (index 4)
  const tokA = page.cells[0].token;
  p = s.nextWin();
  s.windowReply(wPool, 0, `sort:10@${tokA}:14@-1:0`);
  wPool = await p;
  page = poolPage(wPool.text, 0);
  assert.equal(page.cells[0].item, null);
  assert.equal(page.cells[4].item?.name, 'ItemA');
  assert.equal(s.status.items[9], null);
  assert.equal(s.status.items[13]?.name, 'ItemA');

  // Swap ItemA (slot 14) with ItemB (slot 11)
  const tokA2 = page.cells[4].token;
  const tokB = page.cells[1].token;
  p = s.nextWin();
  s.windowReply(wPool, 0, `sort:14@${tokA2}:11@${tokB}:0`);
  wPool = await p;
  page = poolPage(wPool.text, 0);
  assert.equal(page.cells[1].item?.name, 'ItemA');
  assert.equal(page.cells[4].item?.name, 'ItemB');

  // Deposit both items into storage
  p = s.nextWin();
  s.windowReply(wPool, 0, page.cells[1].item.slot);
  wPool = await p;
  page = poolPage(wPool.text, 0);
  assert.equal(page.cells[1].item, null);

  p = s.nextWin();
  s.windowReply(wPool, 0, page.cells[4].item.slot);
  wPool = await p;

  // Return to start menu and open Draw (领取)
  p = s.nextWin();
  s.windowReply(wPool, 0, '0');
  wStart = await p;
  p = s.nextWin();
  s.windowReply(wStart, 0, '2');
  let wDraw = await p;
  assert.equal(wDraw.type, WIN.POOLMAIN);
  let dpage = poolPage(wDraw.text, 0);
  assert.equal(dpage.draw, true);
  assert.equal(dpage.pages, 11);
  assert.equal(dpage.cells[0].item?.name, 'ItemA');
  assert.equal(dpage.cells[1].item?.name, 'ItemB');
  assert.equal(dpage.cells[9].item, null);
  assert.equal(dpage.cells[9].slot, 10);
  assert.equal(dpage.cells[9].acceptsDrop, true);

  // Drag ItemA (storage slot 1) to empty storage slot 10 (index 9)
  p = s.nextWin();
  s.windowReply(wDraw, 0, `sort:1@${dpage.cells[0].token}:10@-1:0`);
  wDraw = await p;
  dpage = poolPage(wDraw.text, 0);
  assert.equal(dpage.cells[0].item, null);
  assert.equal(dpage.cells[9].item?.name, 'ItemA');

  // Swap ItemA (slot 10) with ItemB (slot 2)
  p = s.nextWin();
  s.windowReply(wDraw, 0, `sort:10@${dpage.cells[9].token}:2@${dpage.cells[1].token}:0`);
  wDraw = await p;
  dpage = poolPage(wDraw.text, 0);
  assert.equal(dpage.cells[1].item?.name, 'ItemA');
  assert.equal(dpage.cells[9].item?.name, 'ItemB');

  // Withdraw ItemA (slot 2): ItemB must STAY at slot 10 (not compacted to slot 1)
  p = s.nextWin();
  s.windowReply(wDraw, 0, dpage.cells[1].item.slot);
  wDraw = await p;
  dpage = poolPage(wDraw.text, 0);
  assert.equal(dpage.cells[1].item, null);
  assert.equal(dpage.cells[9].item?.name, 'ItemB');

  // Relogin and confirm storage slot 10 persisted
  await close();
  const s2 = await open(id);
  p = s2.nextWin();
  s2.look(0);
  wStart = await p;
  p = s2.nextWin();
  s2.windowReply(wStart, 0, '2');
  wDraw = await p;
  dpage = poolPage(wDraw.text, 0);
  assert.equal(dpage.cells[9].item?.name, 'ItemB');
  p = s2.nextWin();
  s2.windowReply(wDraw, 0, 'sort:auto:0:0');
  dpage = poolPage((await p).text, 0);
  assert.equal(dpage.cells[0].item?.name, 'ItemB');
  assert.equal(dpage.cells[9].item, null);
  assert.equal(dpage.total, 1);
  console.log('pool item drag sorting OK');
} finally {
  await close();
}
