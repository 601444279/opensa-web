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
    if (i) {
      const j=fields.findIndex(x=>x.startsWith('pet0='));
      const template=fields[j];
      const make=(no,gfx,petId,name,lv)=>template.replace('pet0=', 'pet'+no+'=')
        .replace(/(bi:|bbi:)\d+/g,'$1'+gfx).replace(/dmswc:\d+/,'dmswc:'+petId)
        .replace(/lv:\d+/,'lv:'+lv).replace(/name:[^\\]+/,'name:'+name);
      fields.splice(j,1,make(0,100328,192,'Mount',116),make(1,100360,272,'Dragon',130));
      for(const [k,v] of Object.entries({lv:130,ridepet:0,slt:1,learnride:200})){
        const idx=fields.findIndex(x=>x.startsWith(k+'='));
        if(idx<0) fields.splice(j,0,k+'='+v); else fields[idx]=k+'='+v;
      }
    }
    fs.writeFileSync(file, fields.join('\\n'), 'latin1');
  }
  const a = await open(id), b = await open(id+'c1');
  const pet = a.status.pets[0].petId, other = b.status.pets[0].petId;
  const sort = (...args) => a.sortPets(...args);
  assert.equal(await sort(-1,0,pet,-1,5,-1), 'no changed');
  assert.equal(await sort(-1,0,pet,123456,1,-1), 'no party');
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
  assert.equal(await sort(-1,4,pet,dest,0,other),'no party');
  const bind = await fetch('http://127.0.0.1:5275/gm/companion', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner: id, character: id, group: pageGroup, target: id+'c1', action: 'bind' }),
  });
  assert.equal((await bind.json()).ok, true);
  await wait(400);
  // Slot 0 is mounted, slot 1 is the active Lv130 dragon (#272).
  assert.equal(b.status.player.ridePetNo,0);
  assert.equal(b.status.battlePet,1);
  assert.equal(await b.sortPets(-1,1,272,-1,3,-1),'ok sort');
  assert.equal(b.status.battlePet,3);
  assert.equal(await b.sortPets(-1,0,other,-1,3,272),'ok sort');
  assert.equal(b.status.player.ridePetNo,3);
  assert.equal(b.status.battlePet,0);
  assert.equal(await sort(-1,4,pet,dest,3,other),'no ride');
  assert.equal(a.status.battlePet,4);
  assert.equal(b.status.pets[3].petId,other);
  assert.equal(await b.sortPets(-1,3,other,-1,1,-1),'ok sort');
  assert.equal(b.status.player.ridePetNo,1);
  assert.equal(await sort(dest,0,272,-1,4,pet),'ok sort');
  await wait(350);
  assert.equal(a.status.battlePet,-1);
  assert.equal(b.status.battlePet,-1);
  assert.equal(b.status.pets[0].petId,pet);
  assert.equal(a.status.pets[4].petId,272);
  assert.equal(await sort(dest,0,pet,-1,4,272),'ok sort');
  await wait(300);
  a.renamePet(4,'SortA');
  b.renamePet(0,'SortB');
  await wait(500);
  assert.equal(await sort(-1,4,pet,dest,0,272),'ok sort');
  await wait(300);
  assert.equal(b.status.pets[0].freeName,'SortA');
  assert.equal(a.status.pets[4].freeName,'SortB');
  // 主角和伙伴都能对队内交接的宠物重新命名。
  assert.equal(b.status.pets[0].changeName,1);
  assert.equal(a.status.pets[4].changeName,1);
  a.renamePet(4,'Leader');
  b.renamePet(0,'Partner');
  await wait(500);
  assert.equal(a.status.pets[4].freeName,'Leader');
  assert.equal(b.status.pets[0].freeName,'Partner');
  assert.equal(await sort(dest,0,pet,-1,2,-1),'ok sort');
  assert.equal(await sort(-1,2,pet,-1,4,272),'ok sort');
  await close();
  const saved = await open(id);
  assert.equal(saved.status.pets[2].freeName,'Leader');
  // 原命名伙伴尚未入队，不允许越权覆盖。
  assert.equal(saved.status.pets[4].changeName,0);
  saved.renamePet(4,'ShouldNotChange');
  await wait(400);
  assert.equal(saved.status.pets[4].freeName,'Partner');
  // 重登后验证伙伴下骑和出战宠收回再丢弃的顺序。
  const partner = await open(id+'c1');
  assert.equal(partner.status.player.ridePetNo,1);
  partner.ride(-1);
  partner.petState(1,0);
  partner.dropPet(1);
  await wait(500);
  assert.equal(partner.status.player.ridePetNo,-1);
  assert.equal(partner.status.pets[1],null);
  saved.selectPet(2);
  await wait(400);
  assert.equal(saved.status.battlePet,2);
  saved.selectPet(-1);
  saved.petState(2,0);
  saved.dropPet(2);
  await wait(500);
  assert.equal(saved.status.pets[2],null);
  assert.equal(saved.status.battlePet,-1);
  assert.equal(saved.status.pets[4].freeName,'Partner');
  console.log('pet sorting and drop OK');
} finally { await close(); }
