import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const root=process.cwd()+'/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR,root);assert.equal(process.env.SA_GATEWAY_PORT,'5275');
globalThis.window=globalThis;globalThis.location={port:'5280',hostname:'127.0.0.1'};
const {Session,FS_FLAG,pageGroup}=await import(process.cwd()+'/game/src/net/session.ts');
const pub=fs.existsSync('game/src/companion/account.ts');
const sessions=[],events=[];
async function open(user){
 const s=new Session({onBattle:l=>{if(/^(TRAIN|AWAKE)/.test(l))events.push(l)},onWindow:w=>{if(w.seqno<0)s.windowReply(w,1,'')}});
 sessions.push(s);await s.enter('ws://127.0.0.1:5275',user,'test'+user,user);await wait(700);return s;
}
async function close(){for(const s of sessions.splice(0))s.close();await wait(2000)}
try{
for(const turn of [0,1]){
 const owner='at'+crypto.randomUUID().slice(0,6);
 const target=pub?(await import(process.cwd()+'/game/src/companion/account.ts')).roleAccount(owner,owner,2):owner+'c2';
 for(const u of [owner,target])await open(u);
 await close();
 for(const [i,u] of [owner,target].entries()){
  const path=fs.globSync(root+'/saac/char/*/'+u+'.0.char')[0];
  const lines=fs.readFileSync(path,'latin1').split('\\n');
  for(const [k,v] of Object.entries({fl:8007,x:7+i,y:13,trn:i?0:turn})){
   let n=lines.findIndex(l=>l.startsWith(k+'='));
   if(n<0&&v===0)continue;
   if(n<0)n=lines.findIndex(l=>l.startsWith('lv='));
   if(!lines[n].startsWith(k+'='))lines.splice(n,0,k+'='+v);else lines[n]=k+'='+v;
  }
  fs.writeFileSync(path,lines.join('\\n'),'latin1');
 }
 const a=await open(owner),b=await open(target);
 async function send(action,plan=0,group=pageGroup){
  let r=await fetch('http://127.0.0.1:5275/gm/companion',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner,character:owner,target,group,action,plan})});
  await wait(350);return r.status;
 }
 assert.equal(await send('train',1,'wrong-group'),403);
 if(pub)assert.equal(await send('bind'),200);
 assert.equal(await send('train',1),200);assert.match(events.at(-1)??'',/^TRAIN\|0\|0/);
 a.setFlags(a.status.flags|FS_FLAG.PARTY);b.turn(6);await wait(400);b.party(1);await wait(900);
 assert(a.status.party.some(m=>m?.name===target),'join');
 await send('train',0);console.log(turn,events);
 assert.equal(events.at(-1),turn?'TRAIN|1|2|1':'TRAIN|1|0|0');
 await send('train',1);assert.equal(events.at(-1),turn?'TRAIN|1|1|1':'TRAIN|0|0|0');
 await close();
 if(turn){
 await open(owner);await open(target);if(pub)await send('bind');await send('train',0);assert.equal(events.at(-1),'TRAIN|1|1|1');await close();
 }
}
console.log('PASS awakening',pub)
}finally{await close()}
