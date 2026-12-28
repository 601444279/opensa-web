// python3 tools/server_build/test_session.py node tools/server_build/test_giiru_party_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');

globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session, FS_FLAG } = await import('../../game/src/net/session.ts');
const id = 'ft' + crypto.randomUUID().slice(0, 6), pw = crypto.randomUUID().slice(0, 10);
const users = [id, id+'c1', id+'b', id+'bc1'];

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
    const fields = fs.readFileSync(file, 'latin1').split('\\n');
    for (const [key,value] of Object.entries({fl:31706,x:15+i%2,y:i<2?15:64})) {
      const j = fields.findIndex(l=>l.startsWith(key+'='));
      assert(j>=0);
      fields[j]=key+'='+value;
    }
    fs.writeFileSync(file,fields.join('\\n'),'latin1');
  }
  for (const i of [0,2]) {
    const a=await open(users[i]), b=await open(users[i+1]);
    assert.equal(a.floor,31706);
    assert.equal(b.floor,31706);
    a.setFlags(a.status.flags | FS_FLAG.PARTY);
    b.turn(6);
    await wait(400);
    b.party(1);
    await wait(800);
    const joined=a.status.party.some(m=>m?.name===users[i+1]);
    console.log(i===0?'领奖区':'挑战区',joined);
    assert.equal(joined,i===0);
  }
} finally { await close(); }
