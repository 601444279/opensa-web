// Run only with a new isolated test character.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const root=process.cwd()+'/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR,root);
assert.equal(process.env.SA_GATEWAY_PORT,'5275');
globalThis.window=globalThis;
globalThis.location={port:'5280',hostname:'127.0.0.1'};
const {Session}=await import(process.cwd()+'/game/src/net/session.ts');
const id="rs"+crypto.randomUUID().slice(0,7),pw=crypto.randomUUID().slice(0,10);
const gone=[515,701,702,703,704,707,708,709,710];
const data=root+'/gmsv/data/';
const rows=name=>fs.readFileSync(data+name+'.txt','latin1').split(/\r?\n/).filter(l=>l&&!l.startsWith('#')).map(l=>l.split(','));
const skills=rows('petskill2').map(f=>+f[6]);
assert(gone.every(i=>!skills.includes(i)) && [601,602,603,604,918].every(i=>skills.includes(i)));
for(const f of rows('enemybase1'))assert(!f.slice(25,32).some(v=>gone.includes(+v)));
for(const file of ['psks_10920_41_51','psks_20712_20_4']){
 const shop=fs.readFileSync(data+'npc/genout/'+file,'latin1');
 assert(!shop.includes('702') && shop.includes('918'));
}
let s;
async function open(){
 s=new Session({onWindow:w=>{if(w.seqno<0)s.windowReply(w,1,'')}});
 await s.enter('ws://127.0.0.1:5275',id,pw,id);
 await wait(700);
}
async function close(){s.close();await wait(1800)}
try {
 await open();await close();
 const file=fs.globSync(root+'/saac/char/*/'+id+'.0.char')[0];
 const old=fs.readFileSync(file,'latin1');
 assert(old.includes('\\zpsk1:2\\z'));
 for(let i=0;i<gone.length;i+=3){
  const extra=gone.slice(i,i+3).map((n,j)=>'\\zpsk'+(j+2)+':'+n).join('');
  fs.writeFileSync(file,old.replace('\\zpsk1:2\\z','\\zpsk1:2'+extra+'\\z'),'latin1');
  await open();
  const ids=s.status.petSkills[0].map(v=>v?.id);
  assert(ids.includes(1)&&ids.includes(2)&&!ids.some(v=>gone.includes(v)));
  await close();
  assert(!/\\zpsk\d+:(515|70[1-4789]|710)\\z/.test(fs.readFileSync(file,'latin1')));
 }
 console.log('PASS 9 skills, shops, pet slots, legacy login');
} finally {s?.close()}
