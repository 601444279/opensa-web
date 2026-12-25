import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

globalThis.location = { port: '5840' };
globalThis.window = {};
const { collection, circuitIds } = await import('../src/ui/collection.ts');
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

test('统一积分池调整转数并保留收集位，不混入图鉴奖励', () => {
  const patch = readFileSync(new URL('../../tools/server_build/patches/0129-circuit-quests.patch', import.meta.url), 'utf8');
  const ids = patch.match(/static const int ids\[\] = \{([^}]+)\}/)[1].match(/\d+/g).map(Number);
  assert.deepEqual(circuitIds, ids);
  assert.deepEqual(new Set(group(empty(6), '神社积分抽奖').pets.map(p => p.no)), new Set(ids));
  assert.deepEqual([0,1,2,3,4,5,6].map(t => group(empty(t), '神社积分抽奖').pets.length), [7,15,18,20,25,29,31]);
  const rewards = group(empty(6), '图鉴奖励').pets;
  for (const n of [1182,1177,150]) assert.ok(!rewards.some(p => p.no === n));
  for (const n of [119,117,120]) assert.ok(rewards.some(p => p.no === n && p.zones.length));
  assert.deepEqual([0,1,2,3,4,5,6].map(t => group(empty(t), '来吉卡').pets.length), [11,15,22,30,33,36,38]);
  const locked = collection(6, () => false, [], {...state, cardState:0});
  assert.equal(group(locked, '来吉卡').pets.length, 36);
  for (const n of [145,146]) assert.ok(group(locked, '道具遇敌').pets.some(p => p.no === n));
  assert.ok(group(empty(4), '神社积分抽奖').added.some(p => p.no === 1182));
  assert.ok(!group(empty(5), '神社积分抽奖').pets.some(p => p.no === 4008));
  assert.ok(group(empty(6), '神社积分抽奖').added.some(p => p.no === 4008));
});

test('积分按20分一抽估算，旧签单列，不重复计入积分', () => {
  const bag = [{name:'长毛象签·二等',pile:2}, {name:'长毛象签·一等',pile:3}, null];
  const c = collection(2, p => circuitIds.slice(0,12).includes(p.no), bag, state);
  assert.match(c.summary(), /还缺 6 种宠物.*850积分可抽42次.*旧签5张/);
  assert.match(collection(2, () => true, [], state).summary(), /已集齐/);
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
    神社积分抽奖:29})) {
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
