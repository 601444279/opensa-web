// 通过 test_session.py 运行，只写本次新建测试角色。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session } = await import('../../game/src/net/session.ts');
const id = 'pt' + crypto.randomUUID().slice(0, 6), pw = crypto.randomUUID().slice(0, 10);
const sessions = [];
let win, market;
async function open(user) {
  const s = new Session({ onMarket: text=>market=text, onWindow: w => { if(w.seqno>0) win=w; if (w.seqno < 0) s.windowReply(w, 1, ''); } });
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
  await open(id);
  await close();
  const file = fs.globSync(root+'/saac/char/*/'+id+'.0.char')[0];
  const fields = fs.readFileSync(file,'latin1').split('\\n');
  const j = fields.findIndex(x => x.startsWith('pet0='));
  assert.ok(j >= 0);
  const old = Buffer.from('c0d7b5dbcbb9c2e5','hex').toString('latin1');
  const make = (slot,gfx,no,name) => fields[j].replace('pet0=', 'pet'+slot+'=')
    .replace(/(bi:|bbi:)\d+/g,'$1'+gfx).replace(/dmswc:\d+/,'dmswc:'+no)
    .replace(/lv:\d+/,'lv:70').replace(/name:[^\\]+/,'name:'+name)
    .replace(/ownt:[^\\]*/,'ownt:Buddy').replace(/\\z(?:aea|awa|afi|awi):\d+/g,'');
  fields.splice(j,1,make(0,101437,335,old),make(1,101501,1060,old),make(2,101705,123,'Old'),make(3,101612,35,'Old'),make(4,101867,1178,'Old'));
  for (const [key,value] of Object.entries({fl:1003,x:17,y:13,gld:20000})) {
    const pos=fields.findIndex(x=>x.startsWith(key+'='));
    if(pos<0) fields.push(key+'='+value); else fields[pos]=key+'='+value;
  }
  fs.writeFileSync(file, fields.join('\\n'),'latin1');
  const s=await open(id);
  const birth = session => session.status.petSkills.slice(0,5).map(row=>row.find(k=>k.slot===2)?.id);
  console.log('birth',birth(s));
  assert.deepEqual(birth(s),[603,612,646,915,641]);
  s.turn(2);
  await wait(250);
  s.talk('hi');
  await wait(500);
  assert.ok(win.text.includes("火焰威能"));
  assert.ok(win?.text.includes('魔之诅咒'));
  const parts=win.text.split('|');
  async function teach(name,pet,price) {
    const i=parts.indexOf(name);
    assert.ok(i>=3);
    assert.equal(+parts[i+1],price);
    s.windowReply(win,0,[parts[i+3],pet+1,3,price].join('|'));
    await wait(450);
  }
  await teach('魔之诅咒',0,3000);
  assert.equal(s.status.player.gold,20000);
  await teach('魔之诅咒',1,3000);
  assert.equal(s.status.player.gold,20000);
  await teach('火焰威能',0,2500);
  assert.equal(s.status.player.gold,20000);
  await close();
  const again=await open(id);
  assert.deepEqual(birth(again),[603,612,646,915,641]);
  console.log('PASS: species, cost, persistence');
  await close();
  const other='pt'+crypto.randomUUID().slice(0,6);
  await open(other);
  await close();
  const second=fs.globSync(root+'/saac/char/*/'+other+'.0.char')[0];
  const next=fs.readFileSync(second,'latin1').split('\\n');
  const wolfSlot=next.findIndex(l=>l.startsWith('pet0='));
  assert.ok(wolfSlot>=0);
  fields[j]=next[wolfSlot];
  next.splice(wolfSlot,1,make(0,101875,150,'Wolf'),make(1,101438,985,'Earth'),make(2,101443,1048,'Wind'),make(3,101284,957,'Snake'),make(4,101885,1277,'Cat'));
  fs.writeFileSync(second,next.join('\\n'),'latin1');
  const wolf=await open(other);
  assert.deepEqual(birth(wolf).slice(0,3),[919,601,604]);
  assert.ok(wolf.status.petSkills[3].some(k=>k.id===575));
  assert.ok(wolf.status.petSkills[4].some(k=>k.id===643));
  console.log('PASS: wolf, earth, wind, snake and cat birth');
  await close();
  const pupil='pt'+crypto.randomUUID().slice(0,6);
  await open(pupil);
  await close();
  const third=fs.globSync(root+'/saac/char/*/'+pupil+'.0.char')[0];
  const training=fs.readFileSync(third,'latin1').split('\\n');
  const start=training.findIndex(l=>l.startsWith('pet0='));
  assert.ok(start>=0);
  fields[j]=training[start];
  training.splice(start,1,make(0,100906,811,'Pupil'),make(1,100367,291,'Turkey'),make(2,101875,150,'Wolf'),make(3,100908,813,'Amido'));
  for(const [key,value] of Object.entries({fl:10920,x:40,y:51,gld:1010000})) {
    const i=training.findIndex(l=>l.startsWith(key+'='));
    if(i>=0) training[i]=key+'='+value; else training.push(key+'='+value);
  }
  fs.writeFileSync(third,training.join('\\n'),'latin1');
  const club=await open(pupil);
  assert.equal(birth(club)[3],921);
  async function learn(name,pet,price) {
    win=undefined;
    club.turn(2);
    await wait(250);
    club.talk('hi');
    await wait(500);
    assert.ok(win?.text.includes('涌泉') && win.text.includes('灸烈'),win?.text);
    const row=win.text.split('|'), pos=row.indexOf(name);
    assert.ok(pos>=3);
    assert.equal(+row[pos+1],price);
    club.windowReply(win,0,[row[pos+3],pet+1,3,price].join('|'));
    await wait(500);
  }
  await learn('狂暴攻击',2,1000000);
  assert.equal(club.status.player.gold,1010000);
  await learn('狂暴攻击',0,1000000);
  assert.equal(club.status.player.gold,10000);
  assert.equal(birth(club)[0],541);
  await learn('落马术',0,3000);
  assert.equal(club.status.player.gold,10000);
  await learn('落马术',1,3000);
  assert.equal(club.status.player.gold,7000);
  assert.equal(birth(club)[1],210);
  console.log('PASS: club prices and eligibility');
  await close();
  const temp='pt'+crypto.randomUUID().slice(0,6);
  await open(temp);
  await close();
  const save=fs.globSync(root+'/saac/char/*/'+temp+'.0.char')[0];
  const f=fs.readFileSync(save,'latin1').split('\\n');
  const first=f.findIndex(l=>l.startsWith('pet0='));
  assert.ok(first>=0);
  fields[j]=f[first];
  f.splice(first,1,make(0,100384,331,'Roar'),make(1,100296,112,'Rabbit'),make(2,100264,32,'Charm'),
    make(3,101820,2061,'Rage'),make(4,104186,4008,'Dog'));
  for(const [key,value] of Object.entries({fl:1003,x:17,y:13,gld:20000})) {
    const i=f.findIndex(l=>l.startsWith(key+'='));
    if(i>=0) f[i]=key+'='+value; else f.push(key+'='+value);
  }
  fs.writeFileSync(save,f.join('\\n'),'latin1');
  const trainee=await open(temp);
  trainee.turn(2);
  await wait(250);
  trainee.talk('hi');
  await wait(500);
  const trainer=win, rows=trainer.text.split('|');
  const offers=['尖啸','凯比逆袭','威威的吸引','愤怒改','挑衅反击'];
  assert.deepEqual(rows.filter(t=>t.endsWith('(代用)')),offers.map(t=>t+'(代用)'));
  let gold=20000;
  for(const [i,name] of offers.entries()) {
    const pos=rows.indexOf(name+'(代用)'), cost=[3000,3000,5000,1000,5000][i];
    assert.equal(+rows[pos+1],cost);
    for(const pet of [(i+1)%5,i]) {
      trainee.windowReply(trainer,0,[rows[pos+3],pet+1,3,cost].join('|'));
      await wait(350);
      if(pet===i) gold-=cost;
      assert.equal(trainee.status.player.gold,gold,name);
    }
  }
  await close();
  assert.deepEqual(birth(await open(temp)),[920,922,924,930,933]);
  await close();
  console.log('PASS: all five temporary skills, wrong pets, fees and persistence');
  const data=fs.readFileSync(file,'latin1').split('\\n');
  for(const [k,v] of Object.entries({fl:1000,x:76,y:79,lv:120,gld:800000})) {
    const i=data.findIndex(l=>l.startsWith(k+'='));
    assert.ok(i>=0,k);
    data[i]=k+'='+v;
  }
  fs.writeFileSync(file,data.join('\\n'),'latin1');
  const buyer=await open(id);
  async function ask(args) {
    market='';
    buyer.talk('@market '+args);
    for(let i=0;i<25&&!market;i++) await wait(60);
    assert.ok(market);
    return market;
  }
  const [,town,batch,...types]=(await ask('1000')).split(' ');
  if (!types.includes('1') && !types.includes('4')) { console.log('No gear stall this batch'); } else {
  const key=[town,batch,types.includes('1')?types.indexOf('1'):types.indexOf('4')].join(' ');
  const offer=(await ask(key)).split('~')[2].split('^')[0].split(' ');
  const [item,price]=offer.map(Number);
  assert.ok(item>0&&price>0);
  const buy=key+' 1 '+item+' ';
  assert.equal(await ask(buy+(price+1)),'no expired');
  await ask(buy+price);
  await wait(350);
  assert.equal(buyer.status.player.gold,800000-price);
  assert.ok(buyer.status.items.some(it=>it?.name===offer.slice(4).join(' ')));
  assert.equal(await ask(buy+price),'no sold');
  console.log('PASS: market',item,price);
  }
} finally { await close(); }
