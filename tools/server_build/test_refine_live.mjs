// Run with test_session.py. Seed quest flags and ingredients on a new offline test character only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const root=process.cwd()+'/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR,root);
assert.equal(process.env.SA_GATEWAY_PORT,'5275');
globalThis.window=globalThis;
globalThis.location={port:'5280',hostname:'127.0.0.1'};
const {Session}=await import(process.cwd()+'/game/src/net/session.ts');
const id='rf'+crypto.randomUUID().slice(0,7),pw=crypto.randomUUID().slice(0,10);
let s, file, chats=[], answers=[];
const bag=()=>s.status.items.map(it=>it&&[(it.flags>>>11)-1,it.pile]);
const slot=id=>bag().findIndex(x=>x?.[0]===id);
async function open(){
 chats=[];
 s=new Session({onChat:c=>chats.push(c.text),onPetSkillResult:(...r)=>answers.push(r),
 onWindow:w=>{if(w.seqno<0)s.windowReply(w,1,'')}});
 await s.enter('ws://127.0.0.1:5275',id,pw,id);
 await wait(700);
}
async function close(){s.close();await wait(1700)}
async function setup(fields,items){
 let a=fs.readFileSync(file,'latin1').split('\\n').filter(l=>!/^item\d+=/.test(l));
 for(const [key,v] of Object.entries(fields)){
  const j=a.findIndex(l=>l.startsWith(key+'='));
  assert(j>=0,key); a[j]=key+'='+v;
 }
 a.splice(a.findIndex(l=>l.startsWith('pet0=')),0,...items.map(([i,q=1],k)=>'item'+(k+9)+'=id='+i+'\\zupin='+q));
 fs.writeFileSync(file,a.join('\\n'),'latin1');
 await open();
}
async function claim(code){
 for(let i=0;i<8 && slot(code)<0;i++){
  s.turn(i);await wait(170);s.talk('hi');await wait(320);
 }
 console.log('领书',code,s.pos,slot(code),chats.slice(-3));
 assert(slot(code)>=9);
}
async function useBook(code,target){
 const i=slot(code);assert(i>=9);s.useItem(i,target);await wait(600);
 console.log('学书',code,chats.slice(-2),s.status.petSkills[0].map(k=>[k.id,k.slot]),s.status.appraisal.牙);
 assert.equal(slot(code),-1);
}
await open();await close();
file=fs.globSync(root+'/saac/char/*/'+id+'.0.char')[0];
await setup({fl:8007,x:7,y:13,evt6:0},[[27101]]);
s.useItem(9,1);await wait(500);
assert.equal(slot(27101),9);
await close();
await setup({fl:8007,x:7,y:13,evt6:1<<24},[]);
await claim(27101);await useBook(27101,1);
const sk=s.status.petSkills[0].find(k=>k.id===202);
assert.equal(sk.field,2);
await close();
await setup({fl:7511,x:24,y:10,evt6:7<<24},[[11837,3],[11807],[3014,2]]);
await claim(27102);await useBook(27102,0);
assert.equal(s.status.appraisal.牙,0);
async function refine(slots,ok){
 const before=bag(),n=answers.length;
 s.petSkill(0,sk.slot,slots);
 await wait(700);
 assert.equal(answers.length,n+1,slots);
 assert.deepEqual(answers.at(-1),[ok,0,sk.slot],slots);
 if(!ok)assert.deepEqual(bag(),before);
}
for(const bad of ['9','9|10','9|9|9|9','11|11','8|9','9|54','9|9|9|9|9|9'])await refine(bad,0);
await refine('9|9',1);
assert.equal(bag()[9][1],1);
assert.equal(s.status.appraisal.牙,1);
console.log('精炼',chats.slice(-3),bag().filter(Boolean));
await close();
await open();assert.equal(s.status.appraisal.牙,1);
assert(s.status.petSkills[0].some(k=>k.id===202));
await close();
await setup({fl:7511,x:24,y:10,appr3:60},[[11837,2]]);
await refine('9|9',1);assert.equal(s.status.appraisal.牙,60);
await claim(27102);await useBook(27102,0);assert.equal(s.status.appraisal.石,0);
await close();
// All historical gaps, starting at the first unavailable tier of each family.
const rows=JSON.parse(fs.readFileSync('game/src/data/refine.json'));
const gaps=rows.filter(([id])=>[3008, 3009, 3010, 3011, 3012, 3013, 3014, 3017, 3018, 3019, 3020, 3021, 3022, 3023, 3026, 3027, 3028, 3029, 3036, 3037, 3038, 3041, 3042, 3043, 3044, 3045, 3046, 3047, 3050, 3051, 3052, 3053, 3054, 3055, 3056, 3072, 3073, 3079, 3080, 3082, 3083, 3084, 3085, 3086, 3087, 3088, 3089, 3098, 3099, 3100, 3101, 3102, 3103, 3104, 3105, 3106, 3107, 3108, 3109, 3110, 3111, 3112, 3113, 3116, 3117, 3118, 3129, 3130, 3131, 3149, 3156, 3157, 3158, 3159, 3160, 3161].includes(id));
assert.equal(gaps.length,76);
for(let start=0;start<76;start+=38){
 const batch=gaps.slice(start,start+38);
 const inputs=batch.map(([id])=>[rows[rows.findIndex(r=>r[0]===id)-1][0],5]);
 await setup({fl:2000,x:86,y:88,...Object.fromEntries(Array.from({length:14},(_,i)=>['appr'+i,101]))},inputs);
 for(const [k,[id,name]] of batch.entries()){
  const n=answers.length;
  s.petSkill(0,sk.slot,Array(5).fill(9+k).join('|'));
  for(let t=0;t<30 && answers.length===n;t++)await wait(60);
  assert.deepEqual(answers.at(-1),[1,0,sk.slot],name);
  assert.equal(answers.length,n+1);
  assert.equal(bag()[9+k],null);
  assert(slot(id)>=9,name);
  console.log('实得',id,name);
 }
 await close();
}
console.log('精炼验收通过');
process.exit();
