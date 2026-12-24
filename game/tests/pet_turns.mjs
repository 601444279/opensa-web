import assert from 'node:assert/strict';
import test from 'node:test';
import data from '../src/data/encounter.json' with { type: 'json' };
import { refGrowth, totalGrowth } from '../src/ui/petgrowth.ts';

// 萨村出生，按新取得并能出战的最早转数。剧情赠宠按事件最低条件。
function firstTurn(p) {
  const event = p.no === 170 ? 3 : p.no === 1192 ? 6 :
    p.no === 1164 || (p.no >= 2061 && p.no <= 2065) ? 5 : 0;
  const routes = p.how.filter(h => !h.entrance && (h.source || h.fl));
  return Math.max(p.deployTrans ?? 0, Math.min(
    ...p.zones.map(z => Math.max(p.minTrans ?? 0, z.fl === 61000 ? 5 : 0)),
    ...routes.map(h => h.byVillage?.[0] ?? h.questTrans ?? h.trans ?? (h.kind === 'item' ? p.minTrans ?? 0 : event))));
}

test('454 条图鉴均有来源，413 个固定模板分转和满档三维对齐', () => {
  const fixed = data.pets.filter(p => p.no < 993 || p.no > 1033);
  assert.equal(new Set(data.pets.map(p => p.no)).size, 454);
  assert.equal(fixed.length, 413);
  const groups = Array.from({length:7}, () => []);
  for (const p of fixed) {
    const t = firstTurn(p);
    assert.ok(groups[t], p.name);
    groups[t].push(p);
  }
  assert.deepEqual(groups.map(g => g.length), [223,47,42,36,24,25,16]);
  assert.deepEqual(groups.map(g => g.filter(p => p.zones.some(z => z.lvMin === 1)).length), [140,23,21,15,8,6,4]);
  assert.deepEqual(groups.map(g => Math.max(...g.map(p => Math.round(totalGrowth(refGrowth(p).max)*100)))),
    [519,563,594,619,641,665,693]);
  for (const p of data.pets.filter(p => p.no >= 993 && p.no <= 1033))
    assert.ok(p.how.some(h => h.source === '宠物融合' && h.text.includes('副宠')), p.name);
});

test('71 项调整保留交宠和提前领取，所有并行途径检查同一门槛', () => {
  const turns = [
    [728,729,730,750,756,765,767,788,791,797,798,801,802,803,806,818,819,958,969,1079,1080,1081,1111,1112],
    [85,182,184,294,303,313,725,772,774,1089,1253,1254],
    [55,804,814,815,903,904,1057,1073,1084,1087,1092,2455,2456],
    [125,148,149,176,968,1050,1054],
    [129,167,168,169,179,1182],
    [35,37,118,1177],
    [38,117,120,933,1140],
  ];
  assert.equal(new Set(turns.flat()).size, 71);
  for (const [turn, ids] of turns.entries()) for (const id of ids) {
    const p = data.pets.find(p => p.no === id);
    assert.equal(firstTurn(p), turn, p.name);
    if (p.zones.length || p.how.some(h => h.kind === 'item'))
      assert.equal(p.minTrans ?? 0, [182,184,294].includes(id) ? 0 : turn, p.name);
    for (const h of p.how) if (h.source || h.questId)
      assert.equal(h.questTrans ?? h.trans, turn, p.name);
    if (p.reward) assert.equal(p.reward.trans, turn);
  }
  for (const id of [182,184,294,303]) assert.equal(data.pets.find(p => p.no === id).deployTrans, 1);
});
