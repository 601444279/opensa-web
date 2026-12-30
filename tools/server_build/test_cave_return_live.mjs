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
  for (const [key, value] of Object.entries({ fl: 300, x: 119, y: 171, gld: 5000 })) {
    const j = fields.findIndex(l => l.startsWith(key + '='));
    if (j >= 0) fields[j] = key + '=' + value;
    else fields.splice(fields.length - 1, 0, key + '=' + value);
  }
  fs.writeFileSync(file, fields.join('\n'), 'latin1');
  const s = await open(id);
  console.log('inside',s.pos);
  s.look(6);
  await wait(900);
  console.log('outside',s.pos);
  assert.deepEqual([s.pos.x,s.pos.y],[117,171]);
  s.look(2);
  await wait(600);
  assert.deepEqual([s.pos.x,s.pos.y],[117,171]);
  console.log('cave return OK');
} finally {
  await close();
}
