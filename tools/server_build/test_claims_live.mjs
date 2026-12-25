// python3 tools/server_build/test_session.py node tools/server_build/test_claims_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = {};
globalThis.location = { port: '5280' };
const { Session } = await import('../../game/src/net/session.ts');
const id = 'qa' + crypto.randomUUID().slice(0, 7),
  pw = crypto.randomUUID().slice(0, 10);
let s;
async function login() {
  s = new Session({
    onWindow: (w) => {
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
assert(initial.includes('\\zpsk1:2\\z'));
const items = [12884,13103,20592,12788,1208].map((iid,k) => 'item'+(9+k)+'=id='+iid+'\\zupin='+(k===0?2:1));
const lines = initial.replace(/\\nfl=\d+/, '\\nfl=2000')
  .replace(/\\nx=\d+/, '\\nx=86').replace(/\\ny=\d+/, '\\ny=88')
  .replace(/\\nhp=\d+/, '\\nhp=1').replace(/\\nvi=\d+/, '\\nvi=18000')
  .replace(/\\nlv=\d+/, '\\nlv=100').split('\\n').filter(l => !/^item\d+=/.test(l));
lines.splice(lines.findIndex(l=>l.startsWith('pet0=')),0,...items);
fs.writeFileSync(file, lines.join('\\n').replace('\\zpsk1:2\\z','\\zpsk1:2\\zpsk2:790\\zpsk3:11\\z'), 'latin1');
await login();
try {
  const st=s.status;
  assert.match(st.items[9].memo,/耐久力20回复/);
  assert.match(st.items[13].memo,/攻 -3 防 \+3/);
  assert.equal(st.petSkills[0][2].target,2);
  assert.match(st.petSkills[0][3].memo,/同一回合连续攻击3次/);
  for (const slot of [12,9,10,11]) {
    const hp=st.player.hp;
    s.useItem(slot,0);
    await wait(650);
    const gain=st.player.hp-hp;
    if (slot===12) {
      assert.equal(st.items[12].pile,1);
      assert.equal(gain,0);
    } else if (slot===9) {
      assert.ok(gain>=18 && gain<=22);
      assert.equal(st.items[9].pile,1);
    } else if (slot===10) {
      assert.ok(gain>=9 && gain<=11);
      assert.ok(!st.items[10]);
    } else {
      assert.ok(st.magics.some(m=>m?.name==='南极飓风' && m.memo==='风魔法LV4'));
    }
    console.log('普通账号验收通过', slot, gain);
  }
} finally { await exit(); }
process.exit();
