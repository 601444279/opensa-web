// python3 tools/server_build/test_session.py node --experimental-strip-types tools/server_build/test_shrine_live.mjs
// Only change the fresh test character between sessions. Remove prizes before the next case.
import fs from 'node:fs';
import assert from 'node:assert/strict';
if(process.env.SA_GATEWAY_PORT!=='5275'||process.env.SA_RUN_DIR!==process.cwd()+'/upstream/_run_test')throw Error('test only');
globalThis.window=globalThis;globalThis.location={port:'5280',hostname:'127.0.0.1'};
const {Session}=await import(process.cwd()+'/game/src/net/session.ts');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const root=process.env.SA_RUN_DIR+'/saac/char/';
const id='s'+String(Date.now()).slice(-9),pwd=crypto.randomUUID().slice(0,10);
let s,w,chat=[],f;
let pool;
async function open(){
 pool=undefined;chat=[];w=null;s=new Session({onShrine:p=>pool=p,onChat:c=>chat.push(c.text),onWindow:m=>{if(m.seqno>0)w=m}});
 await s.enter('ws://127.0.0.1:5275',id,pwd,id);await delay(480)
}
async function close(){s.close();await delay(1250)}
function get(k){return fs.readFileSync(f,'latin1').split('\\n').find(v=>v.startsWith(k+'='))?.split('=')[1]}
async function setup(trn,lv,check,item=29103,more={},stacks=1,fill=false){
 let a=fs.readFileSync(f,'latin1').split('\\n').filter(v=>!/^(item\d+|pet[1-4])=/.test(v))
 for(let [k,v] of Object.entries({fl:1000,x:check?110:62,y:check?29:93,lv,trn,circuitday:0,gamblenums:200,shrinecard:0,shrinepoints:0,shrinetasks:0,...more})){
  let j=a.findIndex(u=>u.startsWith(k+'='));assert(j>0,k);a[j]=k+'='+v
 }
 if(more.fl===32021){
  a=a.map(v=>v.startsWith('pet0=')?v.replace(/\\zdmswc:\d+/,'\\zdmswc:693'):v)
 }
 if(item===-1){for(let k=9;k<53;k++)a.splice(a.findIndex(v=>v.startsWith('pet0=')),0,'item'+k+'=id=1514');}
 else if(item)for(let j=0;j<stacks;j++)a.splice(a.findIndex(v=>v.startsWith('pet0=')),0,'item'+(9+j)+'=id='+item+'\\zupin=5')
 if(fill)for(let j=9+stacks;j<53;j++)a.splice(a.findIndex(v=>v.startsWith('pet0=')),0,'item'+j+'=id=1514')
 fs.writeFileSync(f,a.join('\\n'),'latin1');
 await open();
 s.requestQuestFlags();await delay(300);
 if(trn===6) assert.equal(pool,undefined);
 else {
  assert(pool?.length && pool.every(n=>n%4!==0));
  if(trn===1)assert.equal(pool.includes(902*4+1),lv>=50);
  if(trn===0 && more.evt3===1)assert(pool.includes(194*4+3));
  if(trn===5 && lv===100)assert.equal(pool.length,76);
 }
 console.log('login',trn,lv,s.pos, s.status.items.filter(Boolean).map(x=>[x.name,x.pile]).slice(0,3))
 for(let i of [0,1,2,3,4,5,6,7]){s.turn(i);await delay(160);s.talk("hi");await delay(320);if(w||chat.some(x=>x.includes('签到成功'))) {console.log('dir',i);break}}
 console.log('menu',w?.seqno,w?.text,chat.filter(x=>x.includes('签到')))
}
async function reply(choice){const a=w;w=null;s.windowReply(a,choice?0:1,choice||'');await delay(300);console.log('reply',w?.seqno,w?.text);assert(w)
 if(w.seqno===28751){
  assert(!w.text.includes('@gfx'))
  const n=Number(w.text.match(/已抽(\d+)次/)?.[1]??(w.text.includes('使用了1张')?1:0))
  if(!n||s.status.player.transmigration>=6) assert.equal(w.prizeArt,undefined)
  else {
   assert.equal(w.prizeArt?.length,n)
   w.prizeArt.forEach((id,i)=>{
    const line=w.text.split('\n')[i]
    if(line.includes('宠物 · ')) assert(id<=-100000)
    else if(line.includes(' 石币')) assert.equal(id,0)
    else assert(id>0)
   })
  }
 }
}
try{
 await open();await close()
 f=root+fs.readdirSync(root,{recursive:true}).find(x=>x.endsWith('/'+id+'.0.char'));assert(fs.existsSync(f))
 // Existing cards must use the current template; unrelated custom descriptions survive.
 {
  const a=fs.readFileSync(f,'latin1').split('\\n').filter(v=>!/^item\d+=/.test(v))
  for(const [i,k] of [29100,29101,29102,29103,1514].entries())
   a.splice(a.findIndex(v=>v.startsWith('pet0=')),0,'item'+(9+i)+'=id='+k+'\\zen=OLD')
  fs.writeFileSync(f,a.join('\\n'),'latin1')
  await open()
  for(let i=9;i<=12;i++) assert.match(s.status.items[i].memo,/神社/)
  assert.equal(s.status.items[13].memo,'OLD')
  await close()
  console.log('card descriptions OK')
 }
 await setup(0,100,false,0,{fl:32021,x:31,y:29,evt2:17792,evt3:1,skup:0,slt:-1,shrinecard:22021,shrinepoints:34032})
 await reply('1');assert.equal(w.buttons,32)
 s.windowReply(w,32,'');await delay(350);console.log('confirm',w.text);assert.match(w.text,/确定转生/)
 s.windowReply(w,1,'');await delay(700);console.log('rebirth',w.text,chat.filter(x=>x.includes('积分')));await close()
 assert.equal(+get('trn'),1);assert.equal(+get('gamblenums'),400);assert(+get('shrinetasks')&1);assert.equal(+get('shrinecard'),22021);assert.equal(+get('shrinepoints'),34032)
 await setup(1,50,false,-1,{shrinepoints:299499})
 await reply('2');assert.match(w.text,/已抽1次，扣20积分/);await close();assert.equal(+get('gamblenums'),180)
 await setup(1,49,false,29101)
 assert(w?.seqno===28750);await reply('3');assert.match(w.text,/没有当前转数/);await close()
 await setup(1,50,false,29101);await reply('3');assert.match(w.text,/使用了1张/);await close()
 await setup(2,100,false,29103,{shrinecard:299499,shrinepoints:490})
 await reply('3');assert.match(w.text,/极品/);await reply();assert.doesNotMatch(w.text,/重复装备/);await reply('1');assert.match(w.text,/稀有|极品/);await reply();await reply('2');assert.match(w.text,/积分不足/);await close()
 assert.equal(+get('shrinecard'),0);assert.equal(+get('gamblenums'),180)
 await setup(0,30,false,29103);await reply('10');assert.match(w.text,/不足10/);await close()
 assert.equal(+get('gamblenums'),200)
 await setup(0,30,false,29103,{},2);assert.match(w.text,/可用10张/);await reply('10')
 const receipt=w.text.match(/已抽(\d+)次，扣(\d+)张来吉卡，剩余(\d+)张/)
 assert(receipt);assert.equal(+receipt[1],+receipt[2]);assert.equal(+receipt[1]+ +receipt[3],10)
 if(+receipt[1]<10)assert.match(w.text,/已满/)
 await close();assert.equal(+get('gamblenums'),200)
 await setup(2,100,false,29103,{shrinecard:299499},2,true);await reply('10')
 assert.match(w.text,/已抽1次，扣1张来吉卡，剩余9张。全队背包已满/)
 await close();assert.equal(+get('gamblenums'),200)
 const left=fs.readFileSync(f,'latin1').split('\\n').filter(v=>/^item\d+=id=29103\\z/.test(v))
 assert.equal(left.reduce((a,v)=>a+Number(v.match(/\\zupin=(\d+)/)?.[1]??1),0),9)
 await setup(0,30,false,29103);await reply('2');assert.match(w.text,/已抽/);await close()
 await setup(5,100,false,0,{shrinetasks:2047});await close()
 await setup(6,120,false,29103);assert.match(w.text,/40%/);await reply('3');assert.match(w.text,/使用了1张/);await close()
 for(const [t,v] of [[0,60],[1,80],[2,80],[3,100],[4,100],[5,120],[6,80]]){
 await setup(t,99,true,0);assert(chat.some(x=>x.includes('获得'+v+'积分')));s.turn(0);await delay(250);s.talk("hi");await delay(320);assert(chat.some(x=>x.includes('今天已签到')));await close();assert.equal(+get('gamblenums'),200+v)}
 console.log('PASS')
}finally{s?.close()}
