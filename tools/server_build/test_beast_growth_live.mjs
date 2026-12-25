// test_session.py 启动隔离服，仅设置本轮新建普通角色的等级、转数和任务记录。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {refGrowth,totalGrowth} from '../../game/src/ui/petgrowth.ts';

const root=process.cwd()+'/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR,root);
assert.equal(process.env.SA_GATEWAY_PORT,'5275');
const {pets}=await (await fetch('http://127.0.0.1:5280/api/petbase.json')).json();
const pairs=[[777,1273,6.50],[918,1275,6.51],[1140,1274,6.55],[933,1276,6.53]];
for(const [gift,boss,limit] of pairs){
  const a=pets.find(p=>p.no===gift), b=pets.find(p=>p.no===boss);
  assert.deepEqual(a.base,b.base);
  assert.equal(a.rank,b.rank);
  assert.equal(Number(totalGrowth(refGrowth(a).max).toFixed(2)),limit);
}
globalThis.window=globalThis;
globalThis.location={port:'5280',hostname:'127.0.0.1'};
const {Session,BTN}=await import('../../game/src/net/session.ts');
const id='bg'+crypto.randomUUID().slice(0,7),pw=crypto.randomUUID().slice(0,10);
let s;
async function open(){
  s=new Session({onWindow:w=>{console.log(w.buttons,w.text);s.windowReply(w,w.buttons & BTN.NEXT ? BTN.NEXT : w.buttons & BTN.YES ? BTN.YES : BTN.OK,'')}});
  await s.enter('ws://127.0.0.1:5275',id,pw,id);
  await wait(700);
}
async function close(){s.close();await wait(1600)}
try{
  await open();await close();
  const dir=root+'/saac/char/';
  const file=dir+fs.readdirSync(dir,{recursive:true}).find(x=>x.endsWith('/'+id+'.0.char'));
  for(const [trn,lv,count] of [[5,134,0],[5,135,1],[5,140,2],[6,140,4]]){
    const lines=fs.readFileSync(file,'latin1').split('\\n');
    for(const [key,v] of Object.entries({fl:32021,x:35,y:14,trn,lv,evt3:256,evt5:1})){
      const j=lines.findIndex(l=>l.startsWith(key+'='));
      assert(j>0,key);
      lines[j]=key+'='+v;
    }
    fs.writeFileSync(file,lines.filter(l=>!/^pet\d+=/.test(l)).join('\\n'),'latin1');
    await open();
    for(let i=0;i<=count;i++){s.turn(0);await wait(200);s.talk('hi');await wait(1550)}
    const got=s.status.pets.filter(Boolean).map(p=>p.petId);
    console.log(trn,lv,got);
    assert.deepEqual(got,pairs.slice(0,count).map(p=>p[0]));
    await close();
  }
}finally{s?.close()}
