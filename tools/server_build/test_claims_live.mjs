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
let s, onBattle;
async function login() {
  s = new Session({
    onBattle: line => onBattle?.(line),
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
const items = [12884,13103,20592,12788,1208,21151,21152,21153,21154,21155,21156,19315,1625,20244].map((iid,k) => 'item'+(9+k)+'=id='+iid+'\\zupin='+(k===0||k===5?2:1));
const lines = initial.replace(/\\zhp:\d+/, '\\zhp:1').replace(/\\nmp=\d+/, '\\nmp=1').replace(/\\nfl=\d+/, '\\nfl=2000')
  .replace(/\\nx=\d+/, '\\nx=86').replace(/\\ny=\d+/, '\\ny=88')
  .replace(/\\nhp=\d+/, '\\nhp=1').replace(/\\nvi=\d+/, '\\nvi=18000')
  .replace(/\\nlv=\d+/, '\\nlv=100').split('\\n').filter(l => !/^item\d+=/.test(l));
lines.splice(lines.findIndex(l=>l.startsWith('pet0=')),0,...items);
fs.writeFileSync(file, lines.join('\\n').replace('\\zpsk1:2\\z','\\zpsk1:2\\zpsk2:790\\zpsk3:11\\zpsk4:914\\z'), 'latin1');
await login();
try {
  const st=s.status;
  assert.match(st.items[9].memo,/耐久力20回复/);
  assert.match(st.items[13].memo,/攻 -3 防 \+3/);
  assert.equal(st.petSkills[0][2].target,2);
  assert.match(st.petSkills[0][4].memo,/出手前回避修正\+30/);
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
  for (const it of st.items.slice(14,20)) assert.equal(it.target,2);
  assert.match(st.items[21].memo,/20点/);
  assert.match(st.items[22].memo,/武器/);
  const hp=st.player.hp, mp=st.player.mp, pet=st.pets[0].hp;
  s.useItem(14,0);
  await wait(800);
  console.log('全队回复',st.player.hp-hp,st.player.mp-mp,st.pets[0].hp-pet,st.items[14]?.pile);
  assert.ok(st.player.hp>hp && st.player.mp>mp && st.pets[0].hp>pet);
  assert.equal(st.items[14].pile,1);
  s.useItem(20,0);
  await wait(600);
  const slot=st.items.findIndex(it=>it?.name==='五素之羽');
  assert.ok(slot>=0 && slot<9);
  s.moveItem(slot,20);
  await wait(600);
  assert.equal(st.items[20]?.name,'五素之羽');
} finally { await exit(); }

// Same ordinary account, a fresh encounter on the village outskirts.
const wild = lines.join('\\n').replace('\\nfl=2000','\\nfl=100')
  .replace('\\nx=86','\\nx=608').replace('\\ny=88','\\ny=208')
  .replace(/\\nhp=\d+/, '\\nhp=240').replace(/\\nmmp=\d+/, '\\nmmp=100')
  .replace(/\\zvi:\d+/, '\\zvi:20000').replace(/\\zhp:\d+/, '\\zhp:200');
fs.writeFileSync(file,wild,'latin1');
let before, healed=false, sent=false, turn;
onBattle = line => {
  if (line.startsWith('BC|')) {
    const parts=line.split('|'), hp=[];
    for(let i=2;i+12<parts.length;i+=13) hp[parseInt(parts[i],16)]=parseInt(parts[i+5],16);
    if (!before) before=hp;
    else if (sent && hp[0]>before[0] && hp[5]>before[5]) healed=true;
    console.log('战斗耐久',hp[0],hp[5]);
  }
  if (line.startsWith('BA|') && turn!==line.split('|')[2]) {
    turn=line.split('|')[2];
    s.battleCommand(sent?'G':'I|E|14');
    sent=true;
    s.battleCommand('W|FF|FF');
  }
};
await login();
try {
  s.selectPet(0);
  await wait(700);
  s.encounter();
  await wait(800);
  for(let i=0;i<170&&!before;i++){s.walk(608,i%2?207:208,i%2?4:0);await wait(235)}
  for(let i=0;i<48&&!healed;i++) await wait(250);
  assert.ok(healed && sent);
  assert.equal(s.status.items[14]?.pile,1);
} finally { await exit(); }
process.exit();
