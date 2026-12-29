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
  // Two negative rolls used to borrow from adjacent bytes, including speed -1.
  const old = ((200 << 24) - (2 << 16) + (50 << 8) - 1) | 0;
  const saved = fields[j].match(/lvup:(-?\d+)/)[1];
  fields.splice(j + 1, 0, fields[j].replace('pet0=', 'pet1=')
    .replace(/(bi:|bbi:)\d+/g, '$1100470').replace(/dmswc:\d+/, 'dmswc:599')
    .replace(/lvup:-?\d+/, 'lvup:' + old).replace(/lv:\d+/, 'lv:3'));
  fs.writeFileSync(file, fields.join('\\n'), 'latin1');
  for (let pass = 0; pass < 2; pass++) {
    const s = await open(id);
    const [normal, rock] = s.status.pets;
    assert.equal(normal.allocPoint, Number(saved) >>> 0);
    assert.equal(rock.petId, 599);
    assert.equal(rock.level, 3);
    assert.equal(rock.allocPoint, 0xc8003200);
    await close();
    assert.ok(fs.readFileSync(file,'latin1').includes('lvup:' + (0xc8003200 | 0)));
  }
  console.log('PASS: old growth, normal pet and relog');
} finally { await close(); }
