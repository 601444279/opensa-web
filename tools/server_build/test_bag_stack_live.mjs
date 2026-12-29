// python3 tools/server_build/test_session.py node tools/server_build/test_bag_stack_live.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
if (process.env.SA_GATEWAY_PORT !== '5275' || process.env.SA_RUN_DIR !== process.cwd()+'/upstream/_run_test') throw Error('test only');
globalThis.window = globalThis;
globalThis.location = {port:'5280', hostname:'127.0.0.1'};
const { Session } = await import(process.cwd()+'/game/src/net/session.ts');
const wait = ms => new Promise(r => setTimeout(r,ms));
const root = process.env.SA_RUN_DIR+'/saac/char/';
const user = 'i'+String(Date.now()).slice(-9), password = crypto.randomUUID().slice(0,10);
let s, w;
async function open() {
  w = undefined;
  s = new Session({onWindow:m=>{ if (m.seqno>0) w=m; }});
  await s.enter('ws://127.0.0.1:5275',user,password,user);
  await wait(550);
}
async function close() { s.close(); await wait(1300); }
const counts = () => s.status.items.filter(x=>x && (x.flags>>>11)===11802).map(x=>x.pile);
async function stack(args) { s.talk('@bagstack '+args); await wait(330); }
try {
  await open(); await close();
  const file = root+fs.readdirSync(root,{recursive:true}).find(x=>x.endsWith('/'+user+'.0.char'));
  const lines = fs.readFileSync(file,'latin1').split('\\n').filter(v=>!/^item\d+=/.test(v));
  for (const [k,v] of Object.entries({fl:1000,x:65,y:93})) {
    const i = lines.findIndex(t=>t.startsWith(k+'='));
    assert(i>0); lines[i]=k+'='+v;
  }
  const first = lines.findIndex(v=>v.startsWith('pet0='));
  assert(first>0);
  lines.splice(first,0,'item9=id=11801\\zupin=8','item10=id=29103\\zupin=2','item11=id=1514');
  fs.writeFileSync(file,lines.join('\\n'),'latin1');
  await open();
  assert.deepEqual(counts(),[8]);
  for (const args of ['9 11802 8 2','9 11801 8 8','9 11801 8 -1','9 11801 6 0']) await stack(args);
  assert.deepEqual(counts(),[8]);
  await stack('9 11801 8 3'); await stack('9 11801 8 3');
  assert.deepEqual(counts(),[5,3]);
  await close(); await open();
  assert.deepEqual(counts(),[5,3]);
  for (let i=0;i<8 && !w;i++) {s.turn(i); await wait(150); s.talk('hi'); await wait(340);}
  assert.match(w?.text??'',/回收商人/);
  assert.match(w.text,/光滑的石\|0\|[1-9]/);
  assert.match(w.text,/气力回复药\|0\|[1-9]/);
  assert.doesNotMatch(w.text,/来吉卡[^|]*\|0\|/);
  s.windowReply(w,0,'9|1'); await wait(500);
  assert.deepEqual(counts(),[4,3]);
  s.windowReply(w,0,'0'); await wait(350);
  await stack('9 11801 4 0');
  assert.deepEqual(counts(),[3]);
  await close(); await open();
  assert.deepEqual(counts(),[3]);
  console.log('PASS 拆分、失效请求、重登、回收商人、整格丢弃');
} finally { s?.close(); }
