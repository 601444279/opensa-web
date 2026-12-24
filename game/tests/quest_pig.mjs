import assert from 'node:assert/strict';
import test from 'node:test';
import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';

const quest = LATE_REGION_QUESTS.find(q => q.id === 'lf113');
const step = (patch = {}) => quest.state({
  floor: 703, pets: [], end: n => n === 112, now: n => n === 113,
  has: name => name === '不可思议的贝壳', compHas: () => '', ...patch,
}).step;

test('莱比任务按贝壳、本人变身、进森林、领宠和交宠依次导航', () => {
  assert.match(step({ has: () => false }).text, /贝壳/);
  const etar = { floor: 60343, x: 22, y: 21, who: '伊塔' };
  assert.deepEqual(step({ gfx: 100000 }).where, etar);
  assert.deepEqual(step({ floor: 60343, gfx: 100821 }).where, { floor: 703, x: 73, y: 189, who: '小猪肯尔' });
  assert.deepEqual(step({ gfx: 100820 }).where, etar);
  assert.equal(step({ floor: 7452 }).where.who, '比丝');
  assert.equal(step({ floor: 7452, now: () => true }).where.who, '莱多');
  for (const level of [1, 50, 60]) {
    const pets = [{ name: '莱比', petId: 966, level }];
    assert.equal(step({ floor: 7452, pets }).where.who, '比丝');
    assert.equal(step({ end: n => n === 112 || n === 121, pets }).where.who, '欧弟');
  }
});
