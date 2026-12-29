// python3 tools/server_build/test_session.py node tools/server_build/test_pola_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = {port:'5280', hostname:'127.0.0.1'};
const {Session} = await import('../../game/src/net/session.ts');

async function check(fl,x,y,stone,accept) {
  const id='po'+crypto.randomUUID().slice(0,7), pw=crypto.randomUUID().slice(0,10);
  let enemies, s;
  async function login() {
    enemies=[];
    s=new Session({
      onWindow(w) { if (fl===21014 && w.seqno>=0) s.windowReply(w,w.buttons & 4 ? 4 : 1,'') },
      onBattle(line) {
      if (!line.startsWith('BC|') || enemies.length) return;
      const p=line.split('|');
      for(let i=2;i+13<=p.length && p[i];i+=13)
        if(parseInt(p[i],16)>=10) enemies.push([p[i+1],parseInt(p[i+4],16)]);
    }});
    await s.enter('ws://127.0.0.1:5275',id,pw,id);
    await wait(850);
  }
  await login();
  s.close(); await wait(2000);
  const file=fs.globSync(root+'/saac/char/*/'+id+'.0.char')[0];
  const lines=fs.readFileSync(file,'latin1').split('\\n').filter(l=>!/^item\d+=/.test(l));
  for(const [key,v] of Object.entries({fl,x,y,lv:120,vi:30000,hp:1200}))
    { const i=lines.findIndex(l=>l.startsWith(key+'=')); assert.ok(i>=0,key); lines[i]=key+'='+v; }
  if(stone) lines.splice(lines.findIndex(l=>l.startsWith('pet0=')),0,'item9=id='+stone+'\\zupin=1');
  for(let n=0;n<20;n++) {
    fs.writeFileSync(file,lines.join('\\n'),'latin1');
    try {
      await login();
      for(let i=0;i<30 && !enemies.length;i++){
        if(fl===21014){s.turn((7+i)%8);await wait(200);s.talk('hi')}
        else s.stayEncount();
        await wait(400);
      }
      console.log(fl,x,y,stone,enemies);
      assert.ok(enemies.length);
      if(accept(enemies)) return;
    } finally { s.close(); await wait(2300) }
  }
  assert.fail('未抽到目标组 '+fl+' '+stone);
}
await Promise.all([
  check(21014,15,15,0,a=>{
    assert.equal(a.length,10);
    assert.equal(a.filter(([,lv])=>lv===73).length,1);
    assert.equal(a.filter(([,lv])=>lv>=62 && lv<=66).length,9);
    return true;
  }),
  check(5510,28,28,18556,a=>{
    assert.ok(a.every(([,lv])=>lv<=105 || lv===120));
    return a.some(([name,lv])=>name==='奥卡洛斯' && lv===120);
  }),
  check(5501,31,29,0,a=>{
    assert.ok(a.every(([,lv])=>lv>=95 && lv<=105));
    const dragons=a.filter(([name])=>['布洛多斯','布拉奇多斯','斯天多斯','邦恩多斯'].includes(name));
    assert.ok(dragons.every(([,lv])=>lv>=95 && lv<=105));
    return dragons.length;
  }),
  ...[0,18557].map(stone=>check(500,158,312,stone,a=>{
    const dragons=a.filter(([name])=>name==='布林帖斯');
    if(!stone){assert.equal(dragons.length,0);return true}
    assert.ok(dragons.length<=5 && dragons.every(([,lv])=>lv>=105 && lv<=120));
    return dragons.some(([,lv])=>lv===120);
  })),
  ...[0,18559].map(stone=>check(5507,51,46,stone,a=>{
    assert.ok(a.every(([,lv])=>lv<=105 || lv===120));
    const birds=a.filter(([name])=>name==='加美');
    if(!stone){assert.equal(birds.length,0);return true}
    assert.ok(birds.length<=6 && birds.every(([,lv])=>lv===120 || (lv>=95 && lv<=105)));
    return birds.some(([,lv])=>lv===120) && birds.some(([,lv])=>lv<=105);
  })),
]);
process.exit(0);
