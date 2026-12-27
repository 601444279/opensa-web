import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session } = await import('../../game/src/net/session.ts');
const id = 'vs' + crypto.randomUUID().slice(0, 6), pw = crypto.randomUUID().slice(0, 10);
let s, w, file, base, clock;
async function open() {
  s = new Session({
    onWindow: m => { if (m.seqno > 0) {w=m; console.log('window',m.type,m.seqno,m.text.slice(0,260))} },
    onGameTime: t=>{clock=t},
    onChat: c=> console.log('chat',c.text.slice(0,75))
  });
  await s.enter('ws://127.0.0.1:5275',id,pw,id);
  await wait(480);
}
async function close() {s.close(); await wait(1500);}
async function setup(fl,x,y,lv,more={},items=[],gfx=0,petId=0) {
  const fields=base.slice();
  for(const [k,v] of Object.entries({fl,x,y,lv,gld:900000,evt:16,...more})){
    const i=fields.findIndex(l=>l.startsWith(k+'='));
    assert(i>0,k);
    fields[i]=k+'='+v;
  }
  fields.splice(fields.findIndex(l=>l.startsWith('pet0=')),0,...items.map((n,i)=>'item'+(9+i)+'=id='+n+'\\zupin=1'));
  if(gfx){
    const j=fields.findIndex(l=>l.startsWith('pet0='));
    fields[j]=fields[j].replace(/(bbi|bi):\d+/g,'$1:'+gfx);
    if(petId) fields[j]=fields[j].replace(/dmswc:\d+/,'dmswc:'+petId);
  }
  fs.writeFileSync(file,fields.join('\\n'),'latin1');
  await open();
  console.log('setup',fl,lv,s.pos,s.status.player.level);
}
async function talk(msg='hi'){
  w=null;
  for(let i=0;i<8&&!w;i++){s.turn(i);await wait(100);s.talk(msg);await wait(240); if(w)console.log('dir',i)}
}
async function reply(data,button=0){const m=w;w=null;s.windowReply(m,button,data);await wait(400)}
try {
  await open();await close();
  file=fs.globSync(root+'/saac/char/*/'+id+'.0.char')[0];
  base=fs.readFileSync(file,'latin1').split('\\n').filter(l=>!/^item\d+=/.test(l));
  for(const [gfx,petId,trn,lv,ok,evt7=0] of [
    [100373,303,0,140,false],[100373,303,1,79,false],[100373,303,1,80,true],[100373,303,2,79,false],
    [100362,274,0,140,false],[100362,274,1,79,false],[100362,274,1,80,true],
    [101532,1110,2,140,false],[101532,1110,3,79,false],[101532,1110,3,80,true],
    [100369,293,6,140,false],[100370,294,6,140,false],[100904,809,6,140,false],
    [100329,524,6,140,false],[100329,193,6,140,true],
    [100872,777,5,140,false],[100872,777,5,140,true,0x0f000000],
    [100374,304,0,80,true],[101576,1095,0,80,true],
  ]){
    await setup(2000,61,59,lv,{trn,learnride:140,evt7,bbi:100000,bi:100000},[],gfx,petId);
    s.ride(0);await wait(500);
    console.log('ride',trn,lv,petId,s.status.pets[0]?.gfx,s.status.player.ridePetNo);
    assert.equal(s.status.pets[0]?.gfx,gfx);
    assert.equal(s.status.player.ridePetNo,ok?0:-1);
    await close();
  }
  if(process.argv.includes('--rides-only')) process.exit(0);
  await setup(200,106,1012,80);
  for(const phase of ['day','night']){
    s.talk('@clock '+phase);await wait(350);await talk();
    assert.equal(clock,phase==='night'?1620:0);
    assert.match(w.text,phase==='night'?/洛林/:/石像/);
  }
  await close();
  await setup(200,106,1012,80,{nev5:1<<8},[1677,1679]);
  for(const phase of ['day','night']){
    s.talk('@clock '+phase);await wait(350);await talk();
    if(phase==='day'){
      assert.match(w.text,/石像/);
      assert.equal(s.status.items.filter(Boolean).length,2);
    }else{
      assert.match(w.text,/抓走/);
      for(let i=0;i<12 && w;i++) await reply('',(w.buttons&32)?32:(w.buttons&4)?4:1);
      const tears=s.status.items.filter(i=>i?.name==='泪之石');
      console.log('tears',tears.map(i=>i.pile));
      assert.equal(tears.reduce((n,i)=>n+(i.pile||1),0),5);
    }
  }
  await close();
  for(const active of [false,true]){
    await setup(8218,17,22,80,{nev5:active?1<<18:0},[2104,2105,2095]);
    await talk();
    if(active){
      assert.match(w.text,/先去找希尔/);
      await reply('',4);
      assert.equal(s.status.items.filter(Boolean).length,0);
    }else assert.doesNotMatch(w.text,/先去找希尔/);
    await close();
    const saved=fs.readFileSync(file,'latin1').split('\\n');
    assert.equal(!!(Number(saved.find(x=>x.startsWith('evt5=')).slice(5))&(1<<18)),active);
  }
  for(const [lv,key] of [[79,1],[80,1],[79,2],[80,2],[119,3],[120,3]]){
    await setup(2000,61,59,lv);
    await talk('买');
    const price=[0,500000,100000,2500][key], min=key===3?120:80;
    assert.equal(+w.text.split('|')[12+7*(key-1)],min);
    await reply(key+'|1');
    assert.equal(s.status.items.filter(Boolean).length,Number(lv>=min));
    assert.equal(s.status.player.gold,900000-(lv>=min?price:0));
    await close();
  }
  for(const [fl,x,y,job] of [[8216,26,27,1],[8218,13,26,2],[8217,21,19,3]]){
    for(const done of [false,true]){
      const bit=1<<(16+job);
      await setup(fl,x,y,80,{evt5:done?bit:0,nev5:done?0:bit});
      await talk();
      assert.equal(w.seqno,done?28701:28700);
      if(done){
        await reply('1');assert.equal(w.seqno,28702);
        await reply('',4);assert.match(w.text,/已就职/);
      }else assert.match(w.text,/完成本公会试炼/);
      await close();
    }
  }
}finally{s?.close()}
