import assert from 'node:assert/strict';
import test from 'node:test';
import { LATE_TRANS6_QUESTS } from '../src/ui/quest_late_trans6.ts';

test('醒龙按五个品种交宠，伙伴的一级人龙也算，同名不同编号不算', () => {
  const state = LATE_TRANS6_QUESTS.find(q => q.id === 'lr189').state;
  const ownPets = [91,92,93,95].map(petId => ({ petId, level: 1 }));
  const ctx = { level: 80, trans: 5, end: n => n !== 189, now: n => n === 189,
    has: name => name === '醒龙奥义的研究报告', ownPets, pets: [...ownPets, { petId: 2068, name: '邦奇诺', level: 100 }] };
  assert.match(state(ctx).step.text, /还缺邦奇诺/);
  ctx.pets.push({ petId: 94, level: 1 });
  assert.match(state(ctx).step.text, /交给醒龙守护人/);
});
