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
  const { petGrowth, loadPetBase } = await import('../../game/src/ui/petgrowth.ts');
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = path => fetchOriginal('http://127.0.0.1:5274' + path);
  await loadPetBase();
  globalThis.fetch = fetchOriginal;
  const fixture = (line, level, value) => line.replace(/lv:\d+/, 'lv:' + level)
    .replace(/(str|tou|dx):\d+/g, '$1:' + value).replace(/ylv:\d+/, 'ylv:1');
  fields[j] = fixture(fields[j], 100, 25000);
  fields.splice(j+1, 0, fixture(fields[j].replace('pet0=', 'pet1='), 99, 25000));
  fs.writeFileSync(file, fields.join('\\n'), 'latin1');
  const first = await open(id);
  const [a,b] = first.status.pets;
  assert.equal(a.level,100);
  assert.equal(b.level,99);
  assert.equal(petGrowth(a).locked,true);
  assert.equal(petGrowth(b).locked,false);
  assert.equal(a.peakGrowth,(a.atk+a.def+a.quick-a.yatk-a.ydef-a.yquick)/99);
  assert.equal(b.peakGrowth,undefined);
  await close();
  const lines = fs.readFileSync(file,'latin1').split('\\n');
  const saved = lines.findIndex(x => x.startsWith('pet0='));
  assert.match(lines[saved],/peaklevels:99/);
  lines[saved] = fixture(lines[saved], 140, 10000);
  fs.writeFileSync(file, lines.join('\\n'), 'latin1');
  const next = await open(id);
  const pet = next.status.pets[0];
  const result = petGrowth(pet);
  assert.equal(pet.peakGrowth,a.peakGrowth);
  assert.ok(result.score < result.speciesMax);
  assert.equal(result.grade.name,'完美');
  assert.equal(petGrowth({...pet,peakGrowth:undefined}).locked,false);
  console.log('PASS: 99/100, persisted peak and lower current growth after relog');
} finally { await close(); }
