import assert from 'node:assert/strict';
import test from 'node:test';
import encounters from '../src/data/encounter.json' with { type: 'json' };
import { questReward } from '../src/ui/quest_rewards.ts';

test('所有任务补抓都能区分提前做、当前可解锁、跨转和已解锁', () => {
  const ids = new Set(), bits = new Set();
  let total = 0;
  for (const pet of encounters.pets) for (const h of pet.how) {
    if (!h.text.includes('可反复抓 1 级宠')) continue;
    const { questId: id, questBit: bit, questTrans: level } = h;
    ids.add(id);
    bits.add(bit);
    total++;
    const locked = questReward(id, level, 0);
    assert.equal(locked.style, 'ready');
    assert.ok(locked.label.includes(pet.name));
    if (level > 0 && !['lb63','ls45'].includes(id)) {
      assert.equal(questReward(id, level - 1, 0).style, 'later');
      assert.match(questReward(id, level - 1, -1).label, /无需重做/);
    }
    assert.equal(questReward(id, 6, -1).style, 'unlocked');
    if (level < 6 && !['lb63','ls45'].includes(id)) assert.match(questReward(id, level + 1, 0).label, /可补解锁/);
  }
  assert.deepEqual([total, ids.size, bits.size], [36, 24, 26]);
});

test('一转委托用服务端进度，旧服缺少记录时不宣称已解锁', () => {
  for (const [id, bit] of [['lsgai', 1], ['ljpil', 2], ['lsdia', 3]]) {
    assert.match(questReward(id, 1, 0).label, /★ 本转可解锁/);
    assert.equal(questReward(id, 1, 1 << bit).style, 'unlocked');
    assert.doesNotMatch(questReward(id, 1).label, /已解锁|★/);
  }
  assert.match(questReward('ld82', 0, 0).label, /本转可解锁/);
  assert.match(questReward('lb63', 2, 1 << 12).label, /可抓 特雷吉洛.*3 转起可抓 多鲁多/);
  assert.match(questReward('ls45', 3, 1 << 10).label, /可抓 奇朋菲德、奇朋亚斯.*4 转起可抓 奇朋德美、奇朋洛依/);
  assert.equal(questReward('lsyao', 2, 16).style, 'unlocked');
  assert.equal(questReward('lb63', 2, 0).style, 'ready');
  assert.equal(questReward('lb65', 2, 0).style, 'ready');
});

test('水壶按三档水量分别记录，梦幻洞窟保留两个入口', () => {
  const part = questReward('ljpot', 2, 32);
  assert.doesNotMatch(part.label, /胖达利/);
  assert.match(part.label, /胖达多、克利多斯 · 已开 1\/3/);
  assert.equal(questReward('ljpot', 2, 224).style, 'unlocked');
  assert.match(questReward('ls32', 2, 512).label, /毕可斯、毕卡斯/);
});

test('签到显示分转积分和统一抽奖价格', () => {
  for (const [turn, score] of [60,80,80,100,100,120,80].entries()) {
    assert.ok(questReward('checkin', turn).label.includes(`+${score} 积分`));
  }
  assert.match(questReward('checkin', 0).label, /60 积分.*神社20分一抽/);
  assert.match(questReward('checkin', 6).label, /80 积分.*神社20分一抽/);
});

test('旧任务沿用原完成记录，面板列出两个独立补抓点', () => {
  for (const [id, turn, bit, pairs] of [
    ['lsgai', 1, 1, [['固力摩','159,116'], ['伦迪','159,94']]],
    ['lb63', 2, 12, [['多鲁多','158,312'], ['特雷吉洛','140,312']]],
  ]) {
    const hint = questReward(id, turn, 1 << bit);
    assert.equal(hint.style, 'unlocked');
    for (const [name, point] of pairs) {
      assert.ok(hint.label.includes(name));
      assert.ok(hint.detail.split('\n').some(line => line.includes(name) && line.includes(point)));
    }
  }
});

import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';

test('盖洛比认交付记录，肉片用掉或转生后仍然完成', () => {
  const q = LATE_REGION_QUESTS.find(q => q.id === 'lsgai');
  const c = { level: 80, end: () => true, has: () => false, pets: [] };
  for (const trans of [0, 1, 6]) assert.equal(q.state({ ...c, trans, habitats: 2 }).kind, 'done');
  assert.equal(q.state({ ...c, habitats: 4 }).kind, 'todo');
  assert.equal(q.state({ ...c, has: n => n === '宠物忠诚肉片' }).kind, 'done');
});

test('迪克给三种材料，旧进度只补缺的，交齐才导航尊尼', () => {
  const q = LATE_REGION_QUESTS.find(q => q.id === 'lsyao');
  const state = (...items) => q.state({ end: () => true, has: n => items.includes(n) });
  assert.equal(state('奇宝的肉','格尔顿的肉').kind, 'todo');
  assert.match(state('治愈之水','奇宝的肉').step.text, /补领格尔顿的肉$/);
  assert.equal(state('治愈之水').step.where.floor, 1400);
  const step = state('治愈之水','格尔顿的肉','奇宝的肉').step;
  assert.deepEqual([step.where.floor,step.where.x,step.where.y], [6000,62,53]);
  assert.match(state('特效药').step.text, /交给迪克/);
  assert.equal(state('疯狂药草').kind, 'done');
});
