// python3 tools/server_build/test_session.py node tools/server_build/test_refine_drops_live.mjs [--all]
// 仅给本轮新建的普通角色设置站位和战斗属性，不给任何道具。战后检查实际背包编号。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const root = process.cwd() + '/upstream/_run_test';
assert.equal(process.env.SA_RUN_DIR, root);
assert.equal(process.env.SA_GAME_PORT, '19165');
assert.equal(process.env.SA_GATEWAY_PORT, '5275');
globalThis.window = globalThis;
globalThis.location = { port: '5280', hostname: '127.0.0.1' };
const { Session } = await import('../../game/src/net/session.ts');
const all = process.argv.includes('--all');

async function hunt([fl, x, y, expected]) {
  const id = 'qd' + crypto.randomUUID().slice(0, 7), pw = crypto.randomUUID().slice(0, 10);
  const enter = (s) => s.enter('ws://127.0.0.1:5275', id, pw, id);
  const seed = new Session({});
  try {
    await enter(seed);
    await wait(900);
  } finally {
    seed.close();
  }
  await wait(2200);
  const file = fs.globSync(root + '/saac/char/*/' + id + '.0.char')[0];
  const attributes = { fl, x, y, lv: 140, vi: 30000, tou: 13000, str: 500, dx: 0, hp: 2000, skup: 0 };
  const lines = fs.readFileSync(file, 'latin1').split('\\n').filter((v) => !/^item\d+=/.test(v));
  for (const [key, value] of Object.entries(attributes)) {
    const i = lines.findIndex((v) => v.startsWith(key + '='));
    assert(i >= 0, key);
    lines[i] = key + '=' + value;
  }
  const pet=lines.findIndex(l=>l.startsWith('pet0='));
  for (const [key,value] of Object.entries({lv:140,vi:90000,str:130000,tou:90000,dx:90000,hp:5300}))
    lines[pet]=lines[pet].replace('\\z'+key+':'+lines[pet].split('\\z'+key+':')[1]?.split('\\z')[0],'\\z'+key+':'+value);
  fs.writeFileSync(file, lines.join('\\n'), 'latin1');

  let floor, busy = false, ending = false, turn, flag, target, count = 0;
  const monsters = new Set();
  const s = new Session({
    onSelf(p) { floor = p.floor; },
    onWindow(w) { if (w.seqno < 0) s.windowReply(w, 1, ''); },
    onBattle(line) {
      const p = line.split('|');
      if (p[0] === 'BP') {
        busy = true;
        flag = parseInt(p[2], 16);
      }
      if (p[0] === 'BC') {
        target = null;
        for (let i = 2; i + 13 <= p.length && p[i]; i += 13) {
          if (parseInt(p[i], 16) < 10 || parseInt(p[i + 5], 16) <= 0 || parseInt(p[i + 7], 16) & 2) continue;
          target ??= p[i];
          monsters.add(p[i + 1]);
        }
        if (!target) ending = true;
      }
      if (p[0] === 'BU') ending = true;
      if (p[0] === 'BA' && !ending && p[2] !== turn) {
        turn = p[2];
        if (flag & 2) s.battleCommand('N');
        else if (!(parseInt(p[1], 16) & 1)) s.battleCommand("G");
        if (!(flag & 8)) s.battleCommand(target ? 'W|0|' + target : 'W|FF|FF');
      }
    },
    onBattleResult() { count++; ending = true; },
  });
  const obtained = () => s.status.items.filter((it) => it && expected.includes((it.flags >>> 11) - 1));
  try {
    await enter(s);
    await wait(850);
    assert.equal(floor, fl);
    assert(!obtained().length);
    const end = Date.now() + 180000;
    let next = 0;
    while (Date.now() < end) {
      if (ending) {
        await wait(750);
        s.battleOut();
        await wait(400);
        turn = undefined;
        busy = ending = false;
        const found = obtained();
        if (found.length && (!all || expected.every((n) => found.some((it) => (it.flags >>> 11) - 1 === n)))) {
          assert(count > 0);
          console.log('实战掉落', fl, count, [...monsters], found.map((it) => [it.name, (it.flags >>> 11) - 1]));
          return;
        }
        if (s.status.items.filter(Boolean).length > 28) {
          for (const it of s.status.items.filter(Boolean)) {
            if (!expected.includes((it.flags >>> 11) - 1)) { s.dropItem(it.slot); await wait(100); }
          }
        }
      }
      if (!busy && Date.now() > next) {
        s.stayEncount();
        next = Date.now() + 1500;
      }
      await wait(100);
    }
    assert.fail(JSON.stringify({ fl, pos: s.pos, count, monsters: [...monsters], missing: expected, turn }));
  } finally {
    s.close();
  }
}

const areas = [
  [500, 400, 400, [20665]],
  [21007, 55, 51, [11938, 11948, 11958]],
  [8000, 27, 34, [11978, 11988]],
  [701, 290, 217, [12018, 12028]],
  [705, 137, 223, [12048]],
  [706, 102, 291, [12038]],
];
await Promise.all(areas.slice(0, all ? areas.length : 2).map(hunt));
await wait(2200);
process.exit();
