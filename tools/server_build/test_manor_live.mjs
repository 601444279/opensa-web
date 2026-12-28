// python3 tools/server_build/test_session.py node tools/server_build/test_manor_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session, FS_FLAG, pageGroup } = await import('../../game/src/net/session.ts');
const id = 'ft' + crypto.randomUUID().slice(0, 6), pw = crypto.randomUUID().slice(0, 10);
const {roleAccount} = await import('../../game/src/companion/account.ts');
const users = [id, id+'b', roleAccount(id,id,1)];
let w; const awards=[];
const sessions = [];
async function open(user) {
  const s = new Session({
    onStatus: k => { if(k.startsWith("MANOR:")) awards.push(k); },
    onChat: c => console.log(c.text.slice(0,80)),
    onSelf: p => { s.floor = p.floor; },
    onWindow: m => { if(m.seqno>=28760) { w=m; console.log(m.seqno,m.text); } },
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
const rows=JSON.parse(fs.readFileSync('game/src/data/manor_rides.json'));
const file=u=>fs.globSync(root+'/saac/char/*/'+u+'.0.char')[0];
function place(user,row,extra={},dx=0) {
  const fields=fs.readFileSync(file(user),'latin1').split('\\n').filter(l=>!/^item\d+=/.test(l));
  for (const [k,v] of Object.entries({fl:row.floor,x:row.x+dx,y:row.y+1,trn:row.trans,lv:80,gld:row.price,learnride:140,bbi:100000,bi:100000,...extra})) {
    const j=fields.findIndex(l=>l.startsWith(k+'='));
    assert(j>=0,k);
    fields[j]=k+'='+v;
  }
  const j=fields.findIndex(l=>l.startsWith('pet0='));
  fields[j]=fields[j].replace(/(bbi|bi):\d+/g,'$1:'+row.gfx);
  fs.writeFileSync(file(user),fields.join('\\n'),'latin1');
}
async function talk(a,i) {
  w=null;
  a.turn(0); await wait(150); a.talk('hi'); await wait(450);
  assert.equal(w?.seqno,28760+i);
  return w;
}
async function join(a,user){
  const b=await open(user);
  if (user===users[2]) {
    const res=await fetch('http://127.0.0.1:5275/gm/companion',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({owner:id,character:id,target:user,group:pageGroup,action:'bind'})});
    assert.equal(res.status,200);
    await wait(350);
  }
  a.setFlags(a.status.flags | FS_FLAG.PARTY);
  b.turn(6); await wait(400); b.party(1); await wait(700);
  assert(a.status.party.some(m=>m?.name===user));
  return b;
}
try {
  for (const user of users) await open(user);
  await close();
  for (const extra of [{trn:0},{lv:79},{gld:99999}]) {
    place(id,rows[0],extra);
    const a=await open(id);
    const dialog=await talk(a,0);
    a.windowReply(dialog,4,''); await wait(350);
    assert.equal(a.status.player.gold,extra.gld??100000);
    assert(!a.status.items[9]);
    await close();
  }
  for (const [i,row] of rows.entries()) {
    place(id,row);
    const a=await open(id);
    assert.equal(a.status.manorMask,(1<<i)-1);
    a.ride(0); await wait(300); assert.equal(a.status.player.ridePetNo,-1);
    const dialog=await talk(a,i);
    a.windowReply(dialog,4,''); await wait(400);
    assert.equal(a.status.player.gold,0);
    assert(a.status.items[9]?.name.includes(row.name));
    assert.match((await talk(a,i)).text,/已有/);
    let b;
    if(i===0){place(users[1],row,{},1); b=await join(a,users[1]);}
    a.useItem(9); await wait(500);
    assert.equal(a.status.manorMask,(2<<i)-1);
    assert(!a.status.items[9]);
    assert(awards.includes('MANOR:'+i));
    if(b)assert.equal(b.status.manorMask,1);
    a.ride(0); await wait(400); assert.equal(a.status.player.ridePetNo,0);
    a.ride(-1);await wait(300);
    assert.match((await talk(a,i)).text,/已习得/);
    await close();
  }
  assert(fs.readFileSync(file(id),'latin1').split('\\n').some(l=>/^title\d+=2$/.test(l)));
  const a=await open(id);
  assert.equal(a.status.manorMask,1023);
  place(users[2],rows[9],{trn:0,lv:1},1);
  const c=await join(a,users[2]);
  assert.equal(c.status.manorMask,1023);
  console.log('PASS manor rides');
} finally { await close(); }
