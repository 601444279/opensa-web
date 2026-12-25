// python3 tools/server_build/test_session.py node tools/server_build/test_craft_live.mjs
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
const answers = [];
let s;
async function login() {
  s = new Session({
    onPetSkillResult: (...r) => answers.push(r),
    onWindow: (w) => {
      if (w.seqno < 0) s.windowReply(w, 1, '');
    },
  });
  await s.enter('ws://127.0.0.1:5275', id, pw, '制作验收');
  await wait(900);
}
async function exit() {
  s.close();
  await wait(2200);
}
const bag = () => s.status.items.map((it) => it && [(it.flags >>> 11) - 1, it.pile]);
async function use(skill, slots, success) {
  const before = bag(),
    n = answers.length;
  s.petSkill(0, skill, slots);
  await wait(650);
  assert.equal(answers.length, n + 1, slots);
  assert.deepEqual(answers.at(-1), [success, 0, skill], slots);
  if (!success) assert.deepEqual(bag(), before, slots);
}
await login();
await exit();
const file = fs.globSync(root + '/saac/char/*/' + id + '.0.char')[0];
const initial = fs.readFileSync(file, 'latin1');
assert(initial.includes('\\zpsk1:2\\z'));
function setup(full) {
  const ids = [12050, 12206, 11800, 11810, 0, 0, 2838, 12755, 1234, 12174];
  if (full) while (ids.length < 45) ids.push(1514);
  const items = ids.map((iid, k) => 'item' + (9 + k) + '=id=' + iid + '\\zupin=' + (k === 2 ? 3 : 1));
  const lines = initial
    .replace(/\\nfl=\d+/, '\\nfl=2000')
    .replace(/\\nx=\d+/, '\\nx=86')
    .replace(/\\ny=\d+/, '\\ny=88')
    .split('\\n')
    .filter((l) => !/^item\d+=/.test(l));
  lines.splice(
    lines.findIndex((l) => l.startsWith('pet0=')),
    0,
    ...items
  );
  fs.writeFileSync(file, lines.join('\\n').replace('\\zpsk1:2\\z', '\\zpsk1:2\\zpsk2:200\\zpsk3:201\\z'), 'latin1');
}
setup(true);
await login();
assert.equal(s.status.items.filter(Boolean).length, 45);
await use(3, '9|10', 0);
await exit();
setup(false);
await login();
assert.equal(s.status.dishes.size, 0, '仅持有成品不能点亮');
for (const [skill, slots] of [
  [2, '9|10'],
  [3, '13|14'],
  [3, '9|13'],
  [2, '11|12|15'],
  [2, '13|13'],
  [3, '9'],
  [2, '0|11|12'],
]) {
  await use(skill, slots, 0);
}
assert.equal(s.status.dishes.size, 0);
await use(3, '9|10', 1);
const made = [...s.status.dishes];
console.log(
  '实际料理',
  made,
  s.status.items.slice(9, 19).map((it) => it && [it.name, it.flags, (it.flags >>> 11) - 1])
);
assert.equal(made.length, 1);
assert(bag().some((x) => x?.[0] === made[0]));
await wait(600);
await use(2, '11|11', 1);
assert.equal(s.status.items[11].pile, 1);
assert.deepEqual([...s.status.dishes], made);
await exit();
await login();
assert.deepEqual([...s.status.dishes], made, '重登后按角色保留');
await exit();
console.log('通过：满包、错料、混料、装备、重复选料、同叠扣除、实得料理与重登。');
process.exit();
