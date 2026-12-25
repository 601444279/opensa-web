// python3 tools/server_build/test_session.py node tools/server_build/test_party_feathers_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
assert(!fs.existsSync(root + '/gmsv/data/npc/eden3/transfer.create'));
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session, FS_FLAG } = await import('../../game/src/net/session.ts');
const id = 'ft' + crypto.randomUUID().slice(0, 6), pw = crypto.randomUUID().slice(0, 10);
const users = [id, id+'b', id+'c'];
const sessions = [];
async function open(user) {
  const s = new Session({
    onSelf: p => { s.floor = p.floor; },
    onWindow: w => { if (w.seqno < 0) s.windowReply(w, 1, ''); },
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
  for (const user of users) await open(user);
  await close();
  for (const [i, user] of users.entries()) {
    const file = fs.globSync(root+'/saac/char/*/'+user+'.0.char')[0];
    const fields = fs.readFileSync(file, 'latin1').split('\\n').filter(l => !/^item\d+=/.test(l));
    for (const [key, value] of Object.entries({ fl: 8007, x: 7+i, y: 13 })) {
      const j = fields.findIndex(l => l.startsWith(key+'='));
      assert(j >= 0);
      fields[j] = key+'='+value;
    }
    fields.splice(fields.findIndex(l=>l.startsWith('pet0=')),0,
      'item9=id=13066\\zupin=1\\zar=0 3400 63 48\\zen=solo',
      'item10=id=13088\\zupin=1', 'item11=id=2808\\zupin=1');
    fs.writeFileSync(file, fields.join('\\n'), 'latin1');
  }
  const a = await open(id), b = await open(users[1]), c = await open(users[2]);
  assert.match(a.status.items[9].memo,/全体.*奇喀喀村/);
  a.setFlags(a.status.flags | FS_FLAG.PARTY);
  b.turn(6);
  await wait(400);
  b.party(1);
  await wait(800);
  const joined = () => a.status.party.some(m => m?.name === users[1]);
  assert(joined());
  b.useItem(9,0);
  await wait(600);
  assert(b.status.items[9]);
  a.useItem(11,0);
  await wait(600);
  assert(a.status.items[11]);
  assert.deepEqual(sessions.map(s=>s.floor),[8007,8007,8007]);
  for (const [slot, dest] of [[9,3400],[10,100]]) {
    a.useItem(slot,0);
    await wait(1100);
    assert.deepEqual(sessions.map(s=>s.floor),[dest,dest,8007]);
    assert(!a.status.items[slot]);
    assert(b.status.items[slot]);
    assert(joined());
  }
  c.useItem(9,0);
  await wait(1000);
  assert.equal(c.floor,3400);
  assert(!c.status.items[9]);
  console.log('PASS 旧羽毛、洞窟、队伍保留、队员拒用、非羽毛限制、单人');
} finally {
  await close();
}
