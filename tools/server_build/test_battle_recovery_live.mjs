// python3 tools/server_build/test_session.py node tools/server_build/test_battle_recovery_live.mjs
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
const wild = initial.replace(/\\nfl=\d+/, '\\nfl=100')
  .replace(/\\nx=\d+/, '\\nx=608').replace(/\\ny=\d+/, '\\ny=208')
  .replace(/\\nhp=\d+/, '\\nhp=240').replace(/\\nvi=\d+/, '\\nvi=18000')
  .replace(/\\nlv=\d+/, '\\nlv=100').replace(/\\nmp=\d+/, '\\nmp=1')
  .replace(/\\nmmp=\d+/, '\\nmmp=100').split('\\n').filter(l=>!/^item\d+=/.test(l));
wild.splice(wild.findIndex(l=>l.startsWith('pet0=')),0,'item9=id=1596\\zupin=2','item10=id=1597\\zupin=2');
fs.writeFileSync(file,wild.join('\\n'),'latin1');
let turn, started=false, sent=0;
const gains=[];
onBattle = line => {
  if (line.startsWith('BC|')) started=true;
  for (const hit of line.matchAll(/BD\|r0\|1\|1\|d([0-9A-F]+)\|/g)) gains.push(parseInt(hit[1],16));
  if (line.startsWith('BA|') && turn!==line.split('|')[2]) {
    turn=line.split('|')[2];
    s.battleCommand(['I|9|14','I|A|14'][sent++]??'G');
    s.battleCommand('W|FF|FF');
  }
};
await login();
try {
  s.selectPet(0);
  await wait(700);
  s.encounter();
  await wait(800);
  for(let i=0;i<170&&!started;i++){s.walk(608,i%2?207:208,i%2?4:0);await wait(235)}
  for(let i=0;i<60&&gains.length<2;i++) await wait(250);
  console.log('战斗气力',gains,s.status.items[9]?.pile,s.status.items[10]?.pile);
  assert(gains[0]>=27 && gains[0]<=33 && gains[1]>=54 && gains[1]<=66);
  for(const slot of [9,10]) assert.equal(s.status.items[slot]?.pile,1);
} finally { await exit(); }
process.exit();
