// python3 tools/server_build/test_session.py node tools/server_build/test_party_recovery_live.mjs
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
let market;
const sessions = [];
async function open(user) {
  const s = new Session({
    onMarket: text => { market=text; },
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
    for (const [key, value] of Object.entries({ fl: 2000, x: 86+i, y: 88, hp: 1, mp: 1, mmp: 100 })) {
      const j = fields.findIndex(l => l.startsWith(key+'='));
      assert(j >= 0);
      fields[j] = key+'='+value;
    }
    fields.splice(fields.findIndex(l=>l.startsWith('pet0=')),0,
      ...[1596,1597,1974,20803,20804,20805,20873,20830,20806].map((n,i)=>'item'+(9+i)+'=id='+n+'\\zupin=2'));
    fs.writeFileSync(file, fields.join('\\n').replace(/\\zhp:\d+/, '\\zhp:1'), 'latin1');
  }
  const a = await open(id), b = await open(users[1]), c = await open(users[2]);
  a.setFlags(a.status.flags | FS_FLAG.PARTY);
  b.turn(6);
  await wait(400);
  b.party(1);
  await wait(800);
  const joined = () => a.status.party.some(m => m?.name === users[1]);
  assert(joined());

  for (const [slot, amount] of [[9,30],[10,60]]) {
    const before=sessions.map(s=>s.status.player.mp);
    a.useItem(slot,0);
    await wait(700);
    const delta=sessions.map((s,i)=>s.status.player.mp-before[i]);
    console.log('气力变化',slot,delta);
    assert(delta.slice(0,2).every(n=>n>=amount*.9 && n<=amount*1.1));
    assert.equal(delta[2],0);
    assert.equal(a.status.items[slot]?.pile,1);
  }
  assert(sessions.every(s=>s.status.pets[0].hp===1));
  a.useItem(11,0);
  await wait(600);
  assert(sessions.slice(0,2).every(s=>s.status.player.hp>1 && s.status.pets[0].hp>1));
  assert.equal(c.status.player.hp,1);
  assert.equal(a.status.items[11]?.pile,1);
  for (const slot of [12,13,14,15,16,17]) {
    const before=a.status.items[slot].pile;
    a.useItem(slot,0);
    await wait(550);
    console.log('道具',slot,before,a.status.items[slot]?.pile,a.status.player.luck,a.status.pets.filter(Boolean).length);
    assert.equal(a.status.items[slot]?.pile??0,before-1);
    if (slot<=14) assert.equal(a.status.player.luck,slot-9);
    if (slot===15) assert.equal(a.status.pets.filter(Boolean).length,2);
  }
  a.talk('@market 2000');
  await wait(700);
  assert.match(market,/^town 2000 \d+( \d){5}$/);
  console.log('PASS 组队、非队友、宠物、叠药、五摊',market);
} finally { await close(); }

// 使用同一批隔离测试角色。治疗、换装重算属性时不能清掉呼吸时间。
try {
  for (const [i,user] of users.entries()) {
    const file = fs.globSync(root+'/saac/char/*/'+user+'.0.char')[0];
    const fields = fs.readFileSync(file,'latin1').split('\\n').filter(l=>!/^item\d+=/.test(l));
    for (const [key,value] of Object.entries({fl:8007,x:7+i,y:13,hp:i===2?1:20})) {
      fields[fields.findIndex(l=>l.startsWith(key+'='))]=key+'='+value;
    }
    fields.splice(fields.findIndex(l=>l.startsWith('pet0=')),0,'item9=id=1721\\zupin=2','item10=id=20803\\zupin=1');
    fs.writeFileSync(file,fields.join('\\n'),'latin1');
  }
  const a=await open(id), b=await open(users[1]), c=await open(users[2]);
  a.useItem(9,0); await wait(600);
  assert.equal(a.status.items[9]?.pile,1);
  a.useItem(10,0); await wait(600);
  a.useItem(9,0); await wait(600);
  assert.equal(a.status.items[9]?.pile,1);
  const hp=a.status.player.hp, other=b.status.player.hp;
  for(let i=0;i<68 && c.floor!==200;i++) await wait(1000);
  console.log('水下',sessions.map(s=>[s.floor,s.status.player.hp]),hp,other);
  assert.equal(a.status.player.hp,hp);
  assert(b.status.player.hp<other);
  assert.equal(c.floor,200);
  assert.equal(c.status.player.hp,1);
} finally { await close(); }
