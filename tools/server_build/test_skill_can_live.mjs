// python3 tools/server_build/test_session.py node tools/server_build/test_skill_can_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = {};
globalThis.location = { port: '5280' };
const { Session, BTN, WIN } = await import('../../game/src/net/session.ts');
const id = 'qa' + crypto.randomUUID().slice(0, 7),
  pw = crypto.randomUUID().slice(0, 10);
let s, menu;
async function login() {
  s = new Session({

    onWindow: (w) => {
      if (w.seqno === 470) menu=w;
      if (w.seqno < 0) s.windowReply(w, 1, '');
    },
  });
  await s.enter('ws://127.0.0.1:5275', id, pw, '数值验收');
  await wait(900);
}
async function exit() {
  s.close();
  await wait(2200);
}
await login();
await exit();
const file = fs.globSync(root + '/saac/char/*/' + id + '.0.char')[0];
const initial = fs.readFileSync(file, 'latin1');
const fields=initial.split('\\n').filter(l=>!/^item\d+=/.test(l));
fields.splice(fields.findIndex(l=>l.startsWith('pet0=')),0,'item9=id=1752\\zupin=2','item10=id=18560\\zupin=2');
fs.writeFileSync(file,fields.join('\\n').replace(/\\nhp=\d+/,'\\nhp=1').replace(/\\nmp=\d+/,'\\nmp=1'),'latin1');
await login();
try {
  const st=s.status;
  s.useItem(10,0); await wait(700);
  assert(st.player.hp>1 && st.player.mp>1);
  assert.equal(st.items[10].pile,1);
  const original=st.petSkills[0].map(k=>k.id);
  for (const choice of ['','99','3']) {
    menu=null; s.useItem(9,1); await wait(650);
    console.log('技能选择',menu?.type,menu?.text);
    assert.equal(menu?.type,WIN.SELECT);
    assert.match(menu.text,/3\. 空位/);
    s.windowReply(menu,choice?0:BTN.CANCEL,choice);
    await wait(650);
    if (choice!=='3') {
      assert.deepEqual(st.petSkills[0].map(k=>k.id),original);
      assert.equal(st.items[9].pile,2);
    }
  }
  assert.equal(st.items[9].pile,1);
  assert.equal(st.petSkills[0].find(k=>k.slot===2)?.id,607);
} finally { await exit(); }
await login();
try {
  assert.equal(s.status.petSkills[0].find(k=>k.slot===2)?.id,607);
  console.log('PASS 波拉岛的水、取消、越界、学习、重登');
} finally { await exit(); }
process.exit();
