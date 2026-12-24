import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { practiceTarget } from '../src/ui/profession_training.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const patchPath = path.join(root, 'tools/server_build/patches/0223-prof.patch');

function parseCStringBytes(literal) {
  const out = [];
  for (let i = 0; i < literal.length; i++) {
    if (literal[i] === '\\' && literal[i + 1] === 'x') {
      out.push(parseInt(literal.slice(i + 2, i + 4), 16));
      i += 3;
    } else {
      out.push(literal.charCodeAt(i));
    }
  }
  return Buffer.from(out);
}

test('0223-prof.patch 将法师魔法属性和附体关键词改为 GBK 字节', () => {
  const patch = fs.readFileSync(patchPath, 'utf8');

  // 1) battle_magic.c: 火/冰/电 -> GBK BB F0 / B1 F9 / B5 E7
  const magicMatch = patch.match(/\+\s*char magic\[3\]\[5\] = \{"([^"]+)", "([^"]+)", "([^"]+)"\};/);
  assert.ok(magicMatch, 'patch 应包含 magic[3][5] 的 GBK 修改');
  const magicBytes = magicMatch.slice(1, 4).map(parseCStringBytes);
  assert.deepEqual(
    magicBytes.map((b) => b.toString('hex')),
    ['bbf0', 'b1f9', 'b5e7'],
  );

  // 模拟 profession.txt (GBK) 第一段匹配：火=1、冰=2、电=3、无=-1
  const matchMagicType = (gbkOption) => {
    const head = gbkOption.subarray(0, gbkOption.indexOf(0x7c)); // '|'
    const idx = magicBytes.findIndex((m) => m.equals(head));
    return idx >= 0 ? idx + 1 : -1;
  };
  assert.equal(matchMagicType(Buffer.from('bbf07c307c31', 'hex')), 1); // 火|0|1 (火山泉等)
  assert.equal(matchMagicType(Buffer.from('b1f97c307c31', 'hex')), 2); // 冰|0|1 (冰箭术等)
  assert.equal(matchMagicType(Buffer.from('b5e77c307c31', 'hex')), 3); // 电|0|1 (召雷术等)
  assert.equal(matchMagicType(Buffer.from('cede7c307c31', 'hex')), -1); // 无|0|1 (针针相对等)

  // 2) battle_event.c: 击/冻/炎 + 回% + 成% -> GBK 字节且 +3 偏移可正确读出数字
  for (const [label, hex] of [
    ['回%', '\\xBB\\xD8%'],
    ['击', '\\xBB\\xF7'],
    ['冻', '\\xB6\\xB3'],
    ['炎', '\\xD1\\xD7'],
    ['成%', '\\xB3\\xC9%'],
  ]) {
    assert.ok(
      patch.includes(`+${' '}`) && patch.includes(`"${hex}"`),
      `patch 应把 ${label} 改为 ${hex}`,
    );
  }

  // 模拟 profession.txt (GBK) 火/雷/冰附体参数：炎|效%1|回%3|成%100 等
  const turnKey = parseCStringBytes('\\xBB\\xD8%');
  const rateKey = parseCStringBytes('\\xB3\\xC9%');
  const statusKeys = [
    parseCStringBytes('\\xBB\\xF7'), // 击 (雷附体)
    parseCStringBytes('\\xB6\\xB3'), // 冻 (冰附体)
    parseCStringBytes('\\xD1\\xD7'), // 炎 (火附体)
  ];
  const samples = [
    // 火附体: 炎|效%1|回%3|成%100
    { buf: Buffer.from('d1d77cd0a725317cbbd825337cb3c925313030', 'hex'), turn: 3, rate: 100 },
    // 雷附体: 击|效%1|回%1|成%100
    { buf: Buffer.from('bbf77cd0a725317cbbd825317cb3c925313030', 'hex'), turn: 1, rate: 100 },
    // 冰附体: 冻|效%1|回%3|成%100
    { buf: Buffer.from('b6b37cd0a725317cbbd825337cb3c925313030', 'hex'), turn: 3, rate: 100 },
  ];
  for (const s of samples) {
    assert.ok(statusKeys.some((k) => s.buf.includes(k)), '附体状态字应匹配');
    const ti = s.buf.indexOf(turnKey);
    assert.ok(ti >= 0, '回% 应匹配');
    assert.equal(parseInt(s.buf.subarray(ti + 3).toString('ascii'), 10), s.turn);
    const ri = s.buf.indexOf(rateKey);
    assert.ok(ri >= 0, '成% 应匹配');
    assert.equal(parseInt(s.buf.subarray(ri + 3).toString('ascii'), 10), s.rate);
  }
});

test('法师主动魔法与附体可自动练习，被动属性熟练度保持被动不直接施放', () => {
  const mk = (id, mp) => ({ slot: 0, use: 1, id, target: 1, kind: 1, icon: 0, mp, level: 10, name: '', memo: '' });
  assert.equal(practiceTarget(mk(1, 10)), 'enemy');   // 火山泉
  assert.equal(practiceTarget(mk(6, 10)), 'enemy');   // 召雷术
  assert.equal(practiceTarget(mk(12, 10)), 'enemy');  // 冰箭术
  assert.equal(practiceTarget(mk(15, 10)), 'self');   // 火附体
  assert.equal(practiceTarget(mk(16, 10)), 'self');   // 雷附体
  assert.equal(practiceTarget(mk(17, 10)), 'self');   // 冰附体
  assert.equal(practiceTarget(mk(18, 0)), null);      // 火熟练度（被动）
  assert.equal(practiceTarget(mk(19, 0)), null);      // 雷熟练度（被动）
  assert.equal(practiceTarget(mk(20, 0)), null);      // 冰熟练度（被动）
});
