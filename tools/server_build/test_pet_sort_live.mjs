// Run via test_session.py. Only move newly created test characters to adjacent tiles.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session, FS_FLAG, pageGroup } = await import('../../game/src/net/session.ts');
const id = 'pt' + crypto.randomUUID().slice(0, 6), pw = crypto.randomUUID().slice(0, 10);
const sessions = [];
async function open(user) {
  const s = new Session({ onWindow: w => { if (w.seqno < 0) s.windowReply(w, 1, ''); } });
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
  for (const user of [id, id+'c1']) await open(user);
  await close();
  for (const [i, user] of [id, id+'c1'].entries()) {
    const file = fs.globSync(root+'/saac/char/*/'+user+'.0.char')[0];
    const fields = fs.readFileSync(file, 'latin1').split('\\n');
    for (const [key, value] of Object.entries({ fl: 8007, x: 7+i, y: 13 })) {
      const j = fields.findIndex(l => l.startsWith(key+'='));
      assert(j >= 0);
      fields[j] = key+'='+value;
    }
    fs.writeFileSync(file, fields.join('\\n'), 'latin1');
  }
  const a = await open(id), b = await open(id+'c1');
  const pet = a.status.pets[0].petId, other = b.status.pets[0].petId;
  const sort = (...args) => a.sortPets(...args);
  assert.equal(await sort(-1,0,pet,-1,5,-1), 'no changed');
  assert.equal(await sort(-1,0,pet,123456,1,-1), 'no changed');
  assert.equal(await sort(-1,0,pet,-1,4,other), 'no changed');
  a.petState(0,4);
  await wait(200);
  assert.equal(await sort(-1,0,pet,-1,4,-1), 'no mail');
  a.petState(0,0);
  a.selectPet(0);
  await wait(350);
  assert.equal(a.status.battlePet,0);
  assert.equal(await sort(-1,0,pet,-1,4,-1), 'ok sort');
  assert.equal(a.status.battlePet,4);
  assert.equal(a.status.pets[0],null);
  assert.equal(a.status.pets[4].petId,pet);
  a.setFlags(a.status.flags | FS_FLAG.PARTY);
  b.turn(6);
  await wait(400);
  b.party(1);
  await wait(800);
  const dest = a.status.party.find(m => m?.name === id+'c1')?.id;
  assert(dest != null, 'partner join');
  assert.equal(await sort(-1,4,pet,dest,0,other),'no changed');
  const bind = await fetch('http://127.0.0.1:5275/gm/companion', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner: id, character: id, group: pageGroup, target: id+'c1', action: 'bind' }),
  });
  assert.equal((await bind.json()).ok, true);
  await wait(400);
  assert.equal(await sort(-1,4,pet,dest,0,other),'no battle');
  a.selectPet(-1);
  b.selectPet(-1);
  a.renamePet(4,'SortA');
  b.renamePet(0,'SortB');
  await wait(500);
  assert.equal(await sort(-1,4,pet,dest,0,other),'ok sort');
  await wait(300);
  assert.equal(b.status.pets[0].freeName,'SortA');
  assert.equal(a.status.pets[4].freeName,'SortB');
  assert.equal(await sort(dest,0,pet,-1,2,-1),'ok sort');
  assert.equal(await sort(-1,2,pet,-1,4,other),'ok sort');
  await close();
  const saved = await open(id);
  assert.equal(saved.status.pets[2].freeName,'SortB');
  assert.equal(saved.status.pets[4].freeName,'SortA');
  console.log('pet sorting OK');
} finally { await close(); }
