// python3 tools/server_build/test_session.py node tools/server_build/test_wisdom_live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session } = await import('../../game/src/net/session.ts');
const id = 'wc' + crypto.randomUUID().slice(0, 7), pw = crypto.randomUUID().slice(0, 10);
async function check(round) {
  const s = new Session({onWindow: w => { if (w.seqno < 0) s.windowReply(w, 1, ''); }});
  try {
    await s.enter('ws://127.0.0.1:5275', id, pw, '结晶验收');
    await wait(900);
    if (round) {
      const items = s.status.items;
      console.log(round, items[9]?.name, items[10]?.name);
      assert.equal(items.filter(i => i?.name === '智慧的结晶').length, 1);
      assert.equal(!!items[10]?.name, round === 1);
    }
  } finally { s.close(); await wait(2200); }
}
await check(0);
const file = fs.globSync(root + '/saac/char/*/' + id + '.0.char')[0];
const fields = fs.readFileSync(file, 'latin1').split('\\n').filter(l => !/^item\d+=/.test(l));
fields.splice(1, 0, 'item9=id=2517\\zupin=1\\zdrlo=1\\zvalo=1', 'item10=id=2507\\zupin=1\\zdrlo=1');
fs.writeFileSync(file, fields.join('\\n'), 'latin1');
await check(1);
await check(2);
assert.equal(fs.readFileSync(file, 'latin1').match(/item\d+=id=2517\\z/g)?.length, 1);
console.log('PASS 结晶重登保留一枚，其他登出消失道具照常清除');
