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
const { roleAccount } = await import('../../game/src/companion/account.ts');
const one = roleAccount(id,id,1), two = roleAccount(id,id,2);
const sessions = [];
let win;
async function open(user) {
  const s = new Session({ onWindow: w => { if (user===id && w.seqno>0) win=w; if (w.seqno < 0) s.windowReply(w, 1, ''); } });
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
  for (const user of [id, one, two]) await open(user);
  await close();
  for (const [i, user] of [id, one, two].entries()) {
    const file = fs.globSync(root+'/saac/char/*/'+user+'.0.char')[0];
    const fields = fs.readFileSync(file, 'latin1').split('\\n');
    for (const [key, value] of Object.entries({ fl: 1005, x: i ? 23 : 24, y: 15, gld: i ? 10 : 650000 })) {
      const j = fields.findIndex(l => l.startsWith(key+'='));
      if(j<0){fields.splice(1,0,key+'='+value);continue;}
      fields[j] = key+'='+value;
    }
    if (i === 1) {
      const j=fields.findIndex(x=>x.startsWith('pet0='));
      fields[j]=fields[j].replace(/(bi:|bbi:)\d+/g,'$1100329').replace(/dmswc:\d+/,'dmswc:192');
      for(const [k,v] of Object.entries({ridepet:0,learnride:200,bi:101004})){
        const pos=fields.findIndex(x=>x.startsWith(k+'='));
        if(pos<0) fields.splice(j,0,k+'='+v); else fields[pos]=k+'='+v;
      }
    }
    fs.writeFileSync(file, fields.join('\n'), 'latin1');
  }
  let a = await open(id), b = await open(one);
  const style = (...args) => a.companionStyle(...args);
  async function stylist() {
    assert.equal(await style(1),'no stylist');
    win = null;
    a.turn(2);
    await wait(220);
    a.talk('hi');
    await wait(400);
    assert.equal(win?.seqno,282,JSON.stringify(win));
    assert.match(win.text,/伙伴造型.*给我魅力/s);
    if (sessions.length===2) {
      a.windowReply(win,0,'2');
      await wait(350);
      assert.equal(win.seqno,283);
      a.talk('hi');
      await wait(350);
      assert.equal(win.seqno,282);
    }
    a.windowReply(win,0,'1');
    await wait(300);
    assert.equal(win?.seqno,28752);
    assert.equal(win.text,'STYLE');
  }
  await stylist();
  assert.equal(await style(1),'no party');
  async function join(s,target) {
    const bound = await fetch('http://127.0.0.1:5275/gm/companion', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({owner:id,character:id,target,group:pageGroup,action:'bind'})
    });
    assert.equal(bound.status,200);
    await wait(350);
    a.setFlags(a.status.flags | FS_FLAG.PARTY);
    s.turn(2);
    await wait(400);
    s.party(1);
    await wait(800);
  }
  await join(b,one);
  const {tiger,mount} = await import('../../game/src/companion/types.ts');
  for(let who=0;who<12;who++) for(let color=0;color<4;color++){
    const status = (await style(1,100000+who*20+color*5)).split(' ')[7];
    assert.equal(status.slice(0,9),[100327,100328,100329,100330,100351,100352,100353,100354,100396]
      .map(id=>id===100327+tiger({who,color}) || id===mount({who,color})?'2':'0').join(''));
  }
  const quote = await style(1,100005);
  assert.match(quote,/^style 100000 100005 0 650000 1 0 2000020002211111111111$/);
  assert.equal(await style(1,100000,100000,0),'no changed');
  assert.equal(await style(1,100001,100000,0),'no changed');
  assert.equal(await style(1,100005,100000,0),'no changed');
  assert.equal(await style(1,100005,100000,0,1),'ok style');
  await wait(200);
  assert.equal(b.status.player.ridePetNo,-1);
  assert.equal(b.status.player.baseGraNo,100005);
  assert.equal(b.status.pets[0].petId,192);
  await close();
  a = await open(id);
  await stylist();
  b = await open(two);
  await join(b,two);
  assert.equal(await style(2,100035,100000,500000),'ok style');
  assert.match(await style(2,100030),/^style 100035 100030 0 150000 0 0 /);
  assert.equal(await style(2,100030,100035,0),'ok style');
  await close();
  a = await open(id);
  await stylist();
  b = await open(one);
  await join(b,one);
  assert.match(await style(1,100010),/^style 100005 100010 150000 150000 0 1 /);
  assert.equal(await style(1,100005,100000,0),'no changed');
  assert.equal(await style(1,100010,100005,0),'no changed');
  assert.equal(await style(1,100010,100005,150000),'ok style');
  assert.equal(a.status.player.gold,0);
  assert.equal(await style(1,100035,100010,500000),'no gold');
  assert.equal(a.status.player.gold,0);
  assert.equal(await style(1,100015,100010,150000),'no gold');
  await close();
  const saved = user => fs.readFileSync(fs.globSync(root+'/saac/char/*/'+user+'.0.char')[0],'latin1').split('\\n');
  for(const field of ['bbi=100010','fb=30050','dyeused=1','gld=10']) assert(saved(one).includes(field),field);
  console.log('style OK');
} finally { await close(); }
