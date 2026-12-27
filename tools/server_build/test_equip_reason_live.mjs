// Only the fresh test character is edited, while disconnected.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = {port:'5280',hostname:'127.0.0.1'};
const { Session } = await import('../../game/src/net/session.ts');
const id = 'eq'+crypto.randomUUID().slice(0,7), pw = crypto.randomUUID().slice(0,10);
const chat = [];
let s;
async function open() {
  s = new Session({ onChat: c => chat.push(c.text) });
  await s.enter('ws://127.0.0.1:5275',id,pw,id);
  await wait(700);
}
async function close() { s.close(); await wait(1600); }
try {
  await open();
  await close();
  const f = fs.globSync(root+'/saac/char/*/'+id+'.0.char')[0];
  for (const job of [0,1]) {
    const lines = fs.readFileSync(f,'latin1').split('\\n').filter(l => !/^item\d+=/.test(l));
    for (const [key,value] of Object.entries({lv:100,profession_class:job,profession_level:job})) {
      const i = lines.findIndex(l => l.startsWith(key+'='));
      assert(i>=0,key);
      lines[i] = key+'='+value;
    }
    lines.splice(1,0,'item9=id=2038\\zupin=1');
    fs.writeFileSync(f,lines.join('\\n'),'latin1');
    await open();
    assert.equal(s.status.prof.cls,job);
    assert.equal((s.status.items[9].flags >>> 11)-1,2038);
    chat.length = 0;
    s.moveItem(9,0);
    await wait(800);
    console.log(job,s.status.items[0]?.name,s.status.items[9]?.name,chat);
    assert.equal(s.status.items[job ? 0 : 9]?.name,'巨熊头盔');
    if (!job) assert.match(chat.join(' '),/职业不符.*白狼勇士/);
    await close();
  }
} finally { s?.close(); }
process.exit();
