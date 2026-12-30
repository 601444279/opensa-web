import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';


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
    onPlaceSelf: (x,y) => {s.pos={x,y};},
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
  for (const [key, value] of Object.entries({ fl: 7300, x: 109, y: 22, evt:16, evt3:131072, gld: 5000 })) {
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
  addItem(9,11801,'Stone','stone01');
  addItem(10,11801,'Stone','stone02');
  fs.writeFileSync(file, fields.join('\n'), 'latin1');
  const s = await open(id);
  for (const choice of [3,4]) {
    let p=s.nextWin();
    s.look(2);
    let w=await p;
    console.log('start',w.text);
    p=s.nextWin();s.windowReply(w,4,'');w=await p;
    console.log('menu',w.text);
    p=s.nextWin();s.windowReply(w,0,String(choice));w=await p;
    console.log('need',w.text);
    s.windowReply(w,4,'');await wait(600);
    console.log(s.status.items.filter(Boolean).map(i=>i.name));
  }
  const names=s.status.items.filter(Boolean).map(i=>i.name);
  assert(names.includes('铁矿') && names.includes('铜矿'));
  assert(!names.includes('Stone'));
} finally {await close();}
