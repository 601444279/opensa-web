import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const patchPath = new URL('../../tools/server_build/patches/0225-fruit.patch', import.meta.url);
const shop10Path = new URL('../../tools/server_build/manor/gmsv_data/npc/family/npc/shop10_1', import.meta.url);

// 复现 ITEM_useAddexp_Effect 中对 GBK 参数（增=\xD4\xF6，分=\xB7\xD6）的解析与 _ITEM_ADDEXP2 累计逻辑
function parseAddexpGbk(argBytes) {
  const zeng = Buffer.from([0xd4, 0xf6]);
  const fen = Buffer.from([0xb7, 0xd6]);
  const iPower = argBytes.indexOf(zeng);
  const iTime = argBytes.indexOf(fen);
  const readInt = (idx) => {
    if (idx < 0) return 0;
    const m = argBytes.subarray(idx + 2).toString('latin1').match(/^\s*([+-]?\d+)/);
    return m ? Number.parseInt(m[1], 10) : 0;
  };
  const power = readInt(iPower);
  const vtime = readInt(iTime);
  if (power <= 0 || vtime <= 0) return null;
  return { power, vtime };
}

function accumulateAddexp(curPower, curTimeSec, power, vtimeMin) {
  let point = curPower * Math.trunc(curTimeSec / 60);
  if (point >= 72000) return { rejected: true, power: curPower, timeSec: curTimeSec };
  point = Math.min(point + power * vtimeMin, 72000);
  const nextMin = Math.trunc(point / power);
  return { rejected: false, power, timeSec: nextMin * 60 };
}

// 复现 BATTLE_GetExp：保留 1-5 冒险倍率与骑宠 3/5 折算，再叠加 extraExp%
function settleBattleExp({ rawExp, mountedExp = 0, rate = 1, extraExp = 0 }) {
  const adventureRate = Math.max(1, Math.min(5, rate)) * 100;
  let baseExp = rawExp;
  if (baseExp > 0) {
    const mounted = Math.min(baseExp, mountedExp);
    baseExp = Number(((5n * BigInt(baseExp) - 2n * BigInt(mounted)) * BigInt(adventureRate)) / 500n);
  }
  let totalAddExp = baseExp;
  if (baseExp > 0 && extraExp > 0) {
    const bonus = (BigInt(baseExp) * BigInt(extraExp)) / 100n;
    const capped = BigInt(totalAddExp) + bonus;
    totalAddExp = capped > 2147483647n ? 2147483647 : Number(capped);
  }
  return totalAddExp;
}

test('庄园商店包含智慧之果1(20577)与聪明的豆子3(20580)', () => {
  const shop = readFileSync(shop10Path, 'latin1');
  const line = shop.split(/\r?\n/).find((l) => l.startsWith('ItemList:'));
  assert.ok(line, 'shop10_1 缺少 ItemList');
  const ids = line.slice('ItemList:'.length).split(',').map((s) => s.trim());
  assert.ok(ids.includes('20577'), '缺少 20577 智慧之果1');
  assert.ok(ids.includes('20580'), '缺少 20580 聪明的豆子3');
});

test('0225-fruit.patch 保留 battle_item.c CRLF 并覆盖三条修复点', () => {
  const raw = readFileSync(patchPath);
  const text = raw.toString('utf8');

  // 1. item_event.c：未开 _PET_ADD_EXP 时拒绝给非自身目标使用，避免白耗道具
  assert.match(text, /--- a\/server\/gmsv\/item\/item_event\.c\n\+\+\+ b\/server\/gmsv\/item\/item_event\.c\n/);
  assert.match(text, /\+#ifdef _PET_ADD_EXP/);
  assert.match(text, /\+  if \(char_index != toindex\) \{/);

  // 2. battle_item.c：改为 GBK 字节并保留 CRLF 行尾
  const biStart = text.indexOf('--- a/server/gmsv/battle/battle_item.c\n');
  const bStart = text.indexOf('--- a/server/gmsv/battle/battle.c\n');
  assert.ok(biStart >= 0 && bStart > biStart);
  const biChunk = text.slice(biStart, bStart);
  const biBodyLines = biChunk.split('\n').slice(2, -1).filter((l) => !l.startsWith('@@ '));
  assert.ok(biBodyLines.length > 0);
  for (const l of biBodyLines) {
    assert.ok(l.endsWith('\r'), `battle_item.c hunk 行丢失 CRLF: ${JSON.stringify(l)}`);
  }
  assert.match(biChunk, /\+  int item_index, power = 0, vtime = 0;\r/);
  assert.match(biChunk, /\+  if \(\(p = strstr\(arg, "\\xD4\\xF6"\)\) != NULL\) \{\r/);
  assert.match(biChunk, /\+  if \(\(p = strstr\(arg, "\\xB7\\xD6"\)\) != NULL\) \{\r/);
  assert.match(biChunk, /\+  if \(power <= 0 \|\| vtime <= 0\)\r/);

  // 3. battle.c：保留 CHAR_adventureRate，并把 extraExp 计入 totalAddExp
  const bChunk = text.slice(bStart);
  assert.match(bChunk, /CHAR_adventureRate\(char_index\)/);
  assert.match(bChunk, /\+  if \(baseExp > 0 && extraExp > 0\) \{/);
  assert.match(bChunk, /\+    long long bonus = \(long long\)baseExp \* extraExp \/ 100;/);
});

test('GBK 参数解析与累计上限符合原版物品定义', () => {
  // itemset6.txt 真实字节：20577=增50分60, 20580=增150分60
  const fruit1 = Buffer.from('d4f63530b7d63630', 'hex');
  const bean3 = Buffer.from('d4f6313530b7d63630', 'hex');
  assert.deepEqual(parseAddexpGbk(fruit1), { power: 50, vtime: 60 });
  assert.deepEqual(parseAddexpGbk(bean3), { power: 150, vtime: 60 });

  // 异常或 UTF-8 错编码参数会被拦截，不产生除零或未初始化行为
  assert.equal(parseAddexpGbk(Buffer.from('增50分60', 'utf8')), null);
  assert.equal(parseAddexpGbk(Buffer.from('b7d63630', 'hex')), null);
  assert.equal(parseAddexpGbk(Buffer.from('d4f630b7d63630', 'hex')), null);

  // _ITEM_ADDEXP2 累计与 72000 上限
  const first = accumulateAddexp(0, 0, 50, 60);
  assert.deepEqual(first, { rejected: false, power: 50, timeSec: 3600 });
  const second = accumulateAddexp(first.power, first.timeSec, 50, 60);
  assert.deepEqual(second, { rejected: false, power: 50, timeSec: 7200 });
  const capped = accumulateAddexp(100, 720 * 60, 50, 60);
  assert.equal(capped.rejected, true);
});

test('经验结算保留 1-5 倍率与骑宠 3/5 折算，并正确叠加智慧果实百分比', () => {
  for (const rate of [1, 2, 3, 4, 5]) {
    const base = settleBattleExp({ rawExp: 1000, rate, extraExp: 0 });
    assert.equal(base, 1000 * rate);
    assert.equal(settleBattleExp({ rawExp: 1000, rate, extraExp: 50 }), Math.trunc(base * 1.5));
    assert.equal(settleBattleExp({ rawExp: 1000, rate, extraExp: 150 }), Math.trunc(base * 2.5));
  }
  // 骑宠 3/5 折算 + 5 倍率 + 50% 智慧之果1
  assert.equal(settleBattleExp({ rawExp: 1000, mountedExp: 1000, rate: 5, extraExp: 50 }), 4500);
  // 大数值不溢出 int32
  assert.equal(settleBattleExp({ rawExp: 1000000000, rate: 1, extraExp: 150 }), 2147483647);
});
