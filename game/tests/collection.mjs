import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

globalThis.location = { port: '5840' };
globalThis.window = {};
const { collection, circuitIds, exchangeHint } = await import('../src/ui/collection.ts');
const { POKEDEX_PETS, specialKind } = await import('../src/ui/auto_catch.ts');
const state = { seen: 0, points: 850, cardState: 4096, pity: 0, village: 1 };
const empty = turn => collection(turn, () => false, [], state);
const group = (c, name) => c.groups.find(g => g.name === name);

test('每种特殊宠都有途径，同一编号只计一次，地图和任务另核对', () => {
  const c = empty(6);
  for (const p of POKEDEX_PETS.filter(specialKind)) assert.ok(c.total.pets.includes(p), p.name);
  assert.equal(new Set(c.total.pets.map(p => p.no)).size, c.total.pets.length);
  for (const [name, n] of Object.entries({来吉卡:38, 任务补抓:36, 图鉴奖励:16, 宠物融合:41, 饲养丛林:34, 焦热之地:4, 使者赠送:5, 稀有野宠:4}))
    assert.equal(group(c, name).pets.length, n, name);
  assert.equal(group(empty(4), '焦热之地').pets.length, 0);
  assert.deepEqual(group(empty(2), '转生赠送').pets.map(p => p.no), [272]);
  const other = collection(1, () => false, [], {...state, village:8});
  assert.deepEqual(group(other, '转生赠送').pets.map(p => p.no), [232]);
  assert.ok(!empty(5).total.pets.some(p => p.no === 1192));
});

test('各转签池、首次保底和存档位一致，六转一等签与同期图鉴奖励分开', () => {
  const patch = readFileSync(new URL('../../tools/server_build/patches/0129-circuit-quests.patch', import.meta.url), 'utf8');
  const ids = patch.match(/static const int ids\[\] = \{([^}]+)\}/)[1].match(/\d+/g).map(Number);
  assert.deepEqual(circuitIds, ids);
  assert.deepEqual(new Set(empty(6).tickets.flatMap(t => t.pets.map(p => p.no))), new Set(ids));
  const pools = [[5],[5,4],[5,9],[5,12],[5,12,4],[5,12,8],[5,12,11]];
  pools.forEach((sizes, turn) => {
    const c = empty(turn);
    assert.deepEqual(c.tickets.map(t => t.pets.length), sizes);
    assert.deepEqual(c.tickets.map(t => t.draws), sizes.map(n => 3*n-2));
  });
  const rewards = group(empty(6), '图鉴奖励').pets;
  for (const n of [1182,1177,150]) assert.ok(!rewards.some(p => p.no === n));
  for (const n of [119,117,120]) assert.ok(rewards.some(p => p.no === n && p.zones.length));
  assert.deepEqual([0,1,2,3,4,5,6].map(t => group(empty(t), '来吉卡').pets.length), [9,16,22,27,31,35,38]);
  const locked = collection(6, () => false, [], {...state, cardState:0});
  assert.equal(group(locked, '来吉卡').pets.length, 36);
  for (const n of [145,146]) assert.ok(group(locked, '道具遇敌').pets.some(p => p.no === n));
  assert.ok(group(empty(5), '一等签').added.some(p => p.no === 1182));
  assert.ok(!group(empty(5), '一等签').pets.some(p => p.no === 4008));
  assert.ok(group(empty(6), '一等签').added.some(p => p.no === 4008));
});

test('二转二等签缺两种，按同档保底和随身签抵扣，已集齐可全换装备', () => {
  const seen = (1 << 12) - 1;
  const lit = p => circuitIds.slice(0,12).includes(p.no);
  const c = collection(2, lit, [], {...state, seen});
  assert.equal(c.reserve, 150);
  assert.match(c.summary(), /可换装备 700 分/);
  const bag = [{name:'长毛象签·二等',pile:2}, {name:'长毛象签·一等',pile:3}, null];
  const b = collection(2, lit, bag, {...state, seen, pity:2 << 2});
  assert.equal(b.reserve, 50);
  assert.match(exchangeHint(b, 30), /还差 20 分/);
  assert.match(exchangeHint(b, 30), /二等签 · 缺2种，最多4抽，已有2张，再换2张/);
  const full = collection(2, () => true, [], state);
  assert.equal(full.reserve, 0);
  assert.match(full.summary(), /已集齐.*可换装备 850 分/);
  assert.equal(collection(2, lit, [], {...state, seen:seen >> 1}).reserve, 225);
  assert.match(collection(2, lit, [], undefined).summary(), /保守估算/);
});

test('454 种图鉴和 260 种收集目标无缺口，按获取方式去重核对独占数', () => {
  const c = empty(6);
  assert.equal(new Set(POKEDEX_PETS.map(p => p.no)).size, 454);
  assert.equal(c.total.pets.length, 260);
  const sources = pet => new Set(c.total.open.filter(r => r.pet === pet).map(r => r.source));
  for (const p of POKEDEX_PETS) {
    assert.ok(p.zones.length || sources(p).size, p.name);
  }
  for (const [name, count] of Object.entries({来吉卡:21, 图鉴奖励:8, 任务补抓:26, 饲养丛林:27, 宠物融合:41,
    一等签:11, 二等签:11, 三等签:4})) {
    assert.equal(group(c, name).pets.filter(p => sources(p).size === 1).length, count, name);
  }
  for (const [name, ids] of [['来吉卡',[733,1097]], ['图鉴奖励',[749,1090,1091,1070]], ['任务补抓',[160,1114]]]) {
    for (const id of ids) {
      const pet = POKEDEX_PETS.find(p => p.no === id);
      assert.equal(pet.zones.length, 0);
      assert.deepEqual([...sources(pet)], [name]);
    }
  }
});
