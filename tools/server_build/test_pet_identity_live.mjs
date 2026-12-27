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
async function open(user) {
  const s = new Session({ onWindow: w => { if (w.seqno < 0) s.windowReply(w, 1, ''); } });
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
  fields.splice(j,1,make(0,101437,335,old),make(1,101501,1060,old),make(2,101820,2061,'Old'));
  fs.writeFileSync(file, fields.join('\\n'),'latin1');
  for (let pass=0; pass<2; pass++) {
    const s = await open(id);
    const pets = s.status.pets.slice(0,3);
    console.log(pets.map(p => p && [p.petId,p.name,p.freeName,p.level,p.gfx,p.earth,p.water,p.fire,p.wind]));
    assert.deepEqual(pets.map(p => p.name), ['翟贝里恩','雷帝斯洛','利则诺顿改']);
    assert.deepEqual(pets.map(p => p.petId), [335,1060,2061]);
    assert.ok(pets.every(p => p.level===70 && p.freeName==='Buddy'));
    assert.equal(pets[1].fire,0);
    await close();
  }
  console.log('PASS: pet identity');
} finally { await close(); }
