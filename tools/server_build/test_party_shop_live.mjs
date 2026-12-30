// python3 tools/server_build/test_session.py node tools/server_build/test_party_shop_live.mjs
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
const users = [id, id+'b', id+'c', id+'d', id+'e'];
let win;
const sessions = [];
async function open(user) {
  const s = new Session({
    onSelf: p => { s.floor = p.floor; },
    onWindow: w => { if (user === id && w.seqno > 0) win = w; },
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
    for (const [key, value] of Object.entries({ fl: 1009, x: i ? 29 : 28, y: 24 })) {
      const j = fields.findIndex(l => l.startsWith(key+'='));
      assert(j >= 0);
      fields[j] = key+'='+value;
    }
    fields.splice(fields.findIndex(l=>l.startsWith('pet0=')),0,
      'item9=id=2010','item10=id=1514','item11=id=1816','item12=id=11801\\zupin=3');
    fs.writeFileSync(file, fields.join('\\n'), 'latin1');
  }
  const a = await open(id), b = await open(users[1]);
  a.setFlags(a.status.flags | FS_FLAG.PARTY);
  for (const user of users.slice(1)) {
    const member = user===users[1] ? b : await open(user);
    member.turn(6); await wait(400); member.party(1); await wait(850);
    assert.ok(a.status.party.some(m => m?.name === user));
  }
  for (const d of [0,1,2,3,4,5,6,7]) {
    a.turn(d); await wait(150); a.talk('hi'); await wait(350);
    if (win?.text.includes('素材屋(牙、皮)')) break;
  }
  assert.match(win?.text ?? '', /素材屋\(牙、皮\)/);
  const reply = async data => {a.windowReply(win,0,data); await wait(550);};
  await reply('2');
  const rows = win.text.split('|').slice(8);
  const goods = new Map();
  for (let i=0;i+6<rows.length;i+=7) if(rows[i+1]==='0') goods.set(+rows[i+5], rows.slice(i,i+7));
  console.log(win.text.slice(0,520));
  for(const offset of [0,100,200,300,400]) {
    assert.equal(goods.get(offset+9)?.[0],'贝鲁卡的皮毛');
    assert.equal(+goods.get(offset+9)[2],1);
    assert.equal(goods.get(offset+10)?.[0],'气力回复药');
    assert.ok(!goods.has(offset+11));
    assert.equal(goods.get(offset+12)?.[0],'光滑的石');
  }
  const gold=a.status.player.gold;
  await reply('109|1');
  assert.equal(a.status.player.gold,gold+1);
  assert.ok(!b.status.items[9] && a.status.items[9]);
  await reply('112|2');
  assert.equal(b.status.items[12].pile,1);
  assert.equal(a.status.items[12].pile,3);
  assert.equal(a.status.player.gold,gold+1+2*Number(goods.get(112)[2]));
  await reply('410|1');
  assert.ok(!sessions[4].status.items[10] && a.status.items[10]);
  assert.equal(a.status.player.gold,gold+1+2*Number(goods.get(112)[2])+Number(goods.get(410)[2]));
  await reply('111|1');
  assert.ok(b.status.items[11]);
  await close();
  const persisted = await open(users[1]);
  assert.ok(!persisted.status.items[9] && persisted.status.items[11]);
  console.log('PASS 素材屋全队出售、皮毛、跨品类、堆叠、保护、重登');
} finally { await close(); }
