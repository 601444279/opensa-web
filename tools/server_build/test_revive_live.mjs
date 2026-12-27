// python3 tools/server_build/test_session.py node tools/server_build/test_revive_live.mjs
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
const users = [id, id+'b'];
const sessions = [];
async function open(user) {
  const s = new Session({
    onBattle(line) {
      const [cmd, mask, turn] = line.split('|');
      if (cmd === 'BP') s.started = true;
      if (cmd === 'FIELD_WIPE') s.wiped = true;
      if (cmd === 'BA' && turn !== s.turnNo) {
        s.turnNo = turn;
        if (!(parseInt(mask,16) & 1)) s.battleCommand('G');
        s.battleCommand('W|FF|FF');
      }
    },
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
    for (const [key, value] of Object.entries({ fl: 7600, x: 150+i, y: 151, hp: 1 })) {
      const j = fields.findIndex(l => l.startsWith(key+'='));
      assert(j >= 0);
      fields[j] = key+'='+value;
    }

    fs.writeFileSync(file, fields.join('\\n'), 'latin1');
  }
  const a = await open(id), b = await open(users[1]);
  a.setFlags(a.status.flags | FS_FLAG.PARTY);
  b.turn(6);
  await wait(400);
  b.party(1);
  await wait(800);
  assert(a.status.party.some(m => m?.name === users[1]));
  const positions = sessions.map(s => [s.floor,s.pos.x,s.pos.y]);
  assert.equal(a.floor,7600);
  for (let i=0; i<30 && !sessions.every(s => s.wiped); i++) {
    if (!a.started) a.stayEncount();
    await wait(1000);
  }
  for (const s of sessions) {
    assert(s.started && s.wiped, JSON.stringify([s.started,s.wiped,s.turnNo]));
    s.battleOut();
  }
  await wait(1000);
  assert.deepEqual(sessions.map(s => [s.floor,s.pos.x,s.pos.y]), positions);
  console.log('普通双人队团灭原地复活', positions);
} finally {
  await close();
}
process.exit();
