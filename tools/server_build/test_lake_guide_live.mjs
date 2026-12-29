// python3 tools/server_build/test_session.py node tools/server_build/test_lake_guide_live.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
const port = Number(process.env.SA_GATEWAY_PORT);
if (!port || port === 5175 || process.env.SA_RUN_DIR !== process.cwd() + '/upstream/_run_test') throw Error('test only');
globalThis.window = globalThis;
globalThis.location = {port:String(port+5),hostname:'127.0.0.1'};
const {Session} = await import(process.cwd() + '/game/src/net/session.ts');
const {requestLakeGuide} = await import(process.cwd() + '/game/src/ui/lake_guide.ts');
const wait = ms => new Promise(r => setTimeout(r,ms));
const root = process.env.SA_RUN_DIR + '/saac/char/';
const id = 'g' + String(Date.now()).slice(-9), pwd = crypto.randomUUID().slice(0,10);
let s, guide;
const chat=[], replies=[];
async function open() {
  s = new Session({
    onObjects:objects => { guide = objects.find(o => o.name === '巴那姆湖带路人') ?? guide; },
    onParty:(req,ok) => replies.push([req,ok]),
    onChat:c => chat.push(c.text),
  });
  await s.enter('ws://127.0.0.1:' + port, id, pwd, id);
  await wait(850);
}
try {
  await open();
  s.close();
  await wait(1250);
  const file = root + fs.readdirSync(root,{recursive:true}).find(x => x.endsWith('/' + id + '.0.char'));
  const lines = fs.readFileSync(file,'latin1').split('\\n');
  for (const [k,v] of Object.entries({fl:300,x:394,y:341,lv:80})) {
    const j = lines.findIndex(line => line.startsWith(k+'='));
    assert(j>0,k);
    lines[j]=k+'='+v;
  }
  fs.writeFileSync(file,lines.join('\\n'),'latin1');
  await open();
  assert(guide);
  assert.notEqual(guide.kind,1);
  assert.deepEqual([guide.x,guide.y],[394,340]);
  const request = yes => requestLakeGuide([],async()=>yes,()=>true,()=>false,req=>{s.turn(0);s.party(req);},assert.fail);
  await request(false);
  await wait(250);
  assert.equal(replies.length,0);
  await request(true);
  await wait(700);
  assert.deepEqual(replies.at(-1),[1,1]);
  assert.equal(s.status.party[0]?.name,guide.name);
  s.talk('出发');
  await wait(1100);
  assert(chat.some(t=>t.includes('出发吧')),JSON.stringify(chat));
  console.log('PASS 巴那姆湖带路人：取消、组队和出发');
} finally {
  s?.close();
  await wait(900);
}
