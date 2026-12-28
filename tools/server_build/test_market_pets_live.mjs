// python3 tools/server_build/test_session.py node tools/server_build/test_market_pets_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { plazas } from '../../game/src/ui/plazas.ts';
const root = process.cwd()+'/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR,root);
assert.equal(process.env.SA_GATEWAY_PORT,'5275');
globalThis.window=globalThis;
globalThis.location={port:'5280',hostname:'127.0.0.1'};
const { Session }=await import('../../game/src/net/session.ts');
const user='mk'+crypto.randomUUID().slice(0,7), pw=crypto.randomUUID().slice(0,10);
let s,file,reply;
async function login() {
  s=new Session({onMarket:t=>reply=t});
  await s.enter('ws://127.0.0.1:5275',user,pw,user);
  await wait(550);
}
async function close() { s.close(); await wait(1550); }
function edit(values) {
  let lines=fs.readFileSync(file,'latin1').split('\\n');
  for (const [k,v] of Object.entries(values)) {
    const i=lines.findIndex(t=>t.startsWith(k+'='));
    assert(i>=0,k);
    lines[i]=k+'='+v;
  }
  fs.writeFileSync(file,lines.join('\\n'),'latin1');
}
async function ask(key) {
  reply='';
  s.talk('@market '+key);
  for (let i=0;i<25&&!reply;i++) await wait(60);
  assert(reply,key);
  return reply;
}
try {
  await login(); await close();
  file=fs.globSync(root+'/saac/char/*/'+user+'.0.char')[0];
  let key, floor;
  for (const [fl,[x,y]] of Object.entries(plazas)) {
    edit({fl,x,y,lv:120,trn:6,gld:800000,mkepoch:0});
    await login();
    const [,town,batch,...types]=(await ask(fl)).split(' ');
    if(types.includes('2')) {key=[town,batch,types.indexOf('2')].join(' ');floor=fl;break;}
    await close();
  }
  assert(key);
  const townList=await ask(floor);
  const stalls=townList.split(' ').slice(3);
  assert(stalls.length>=6 && stalls.length<=10);
  assert.equal(await ask(floor),townList);
  console.log('stalls',townList);
  const first=await ask(key);
  console.log('old save',first);
  const held=s.status.pets.filter(Boolean).map(p=>p.petId);
  for(const line of first.split('~').slice(1)) if(line.startsWith('-')) assert(held.includes(+line.split('^P ')[1].split(' ')[0]));
  await close();
  edit({mkh0:7,mkepoch:0});
  await login();
  const list=await ask(key);
  console.log('eligible',list);
  const offers=list.split('~').slice(1).map(row=>row.split('^'));
  const pet=offers.findIndex(([v])=>v.startsWith('-'));
  const gear=offers.findIndex(([,m])=>m.startsWith('G '));
  assert(pet>=0 && gear>=0);
  const buy=i=>key+' '+i+' '+offers[i][0].split(' ').slice(0,2).join(' ');
  const price=i=>+offers[i][0].split(' ')[1];
  const before=s.status.player.gold;
  assert.equal(await ask(key+' '+pet+' -1 1'),'no expired');
  assert.equal(await ask(key),list);
  await close(); await login();
  assert.equal(await ask(key),list);
  const slot=s.status.pets.findIndex(x=>!x);
  await ask(buy(pet)); await wait(300);
  const p=s.status.pets[slot];
  const preview=offers[pet][1].split(' ').slice(1,12).map(Number);
  assert.deepEqual([p.petId,p.petRank,p.allocPoint>>>0,p.hp,p.atk,p.def,p.quick,p.earth,p.water,p.fire,p.wind],preview);
  assert.equal(p.level,1);
  assert.equal(s.status.player.gold,before-price(pet));
  assert.equal(await ask(buy(pet)),'no sold');
  await ask(buy(gear)); await wait(300);
  assert.equal(s.status.player.gold,before-price(pet)-price(gear));
  assert(s.status.items.some(it=>it&&it.name===offers[gear][0].split(' ').slice(4).join(' ')));
  await close(); await login();
  assert.equal(await ask(buy(gear)),'no sold');
  // The second bank must not share any sold bits with the first five sellers.
  const high=stalls.findIndex((kind,i)=>i>=5 && kind!=='2');
  if (high>=5) {
    const stallKey=i=>townList.split(' ').slice(1,3).join(' ')+' '+i;
    const other=await ask(stallKey(high-5));
    const line=(await ask(stallKey(high))).split('~')[1].split(' ');
    const order=stallKey(high)+' 0 '+line[0]+' '+line[1];
    await ask(order);
    assert.equal(await ask(stallKey(high-5)),other);
    await close(); await login();
    assert.equal(await ask(order),'no sold');
    console.log('PASS independent sale',high+1);
  }
  assert.equal(s.status.pets[slot].allocPoint,p.allocPoint);
  await close();
  edit({trn:0,lv:1});
  await login();
  const low=await ask(key);
  console.log('low',low);
  assert.match(low,/ 1 [^^]+\^G /);
  assert.equal((await ask(floor)).split(' ')[0],'town');
  // Visit the one album/rebirth slot with just the 10% receipt and no reward pet on hand.
  await close();
  function roll(a) {
    a=Math.imul(a^(a>>>16),0x7feb352d);
    a=Math.imul(a^(a>>>15),0x846ca68b);
    return (a^(a>>>16))>>>0;
  }
  const batch=+key.split(' ')[1], index=Array.from({length:24},(_,i)=>i).find(i=>(7*i+roll(batch)%24)%24===6);
  const fl=Object.keys(plazas)[index], [x,y]=plazas[fl];
  edit({fl,x,y,trn:0,lv:120,dexawards:0,mkepoch:0});
  await login();
  const [,town,epoch,...types]=(await ask(fl)).split(' ');
  if (types.includes('2')) {
    const here=[town,epoch,types.indexOf('2')].join(' ');
    assert.doesNotMatch(await ask(here),/\^P 749 /);
    await close();
    edit({dexawards:1,mkepoch:0});
    await login();
    const unlocked=await ask(here);
    console.log('album',unlocked);
    assert.match(unlocked,/\^P 749 /);
    await close();
    edit({trn:1,lv:1});
    await login();
    assert.doesNotMatch(await ask(here),/\^P 749 /);
  }
  console.log('PASS market');
} finally {s?.close();await wait(1500);}
