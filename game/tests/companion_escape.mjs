import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = {port:'5280'};
globalThis.window = {};
globalThis.localStorage = {getItem:()=>null};
const { CompanionBrain } = await import('../src/companion/brain.ts');

test('伙伴本人逃跑成功才退出，组合演出和重复离场只回队一次', () => {
  let exits=0, rejoins=0;
  const brain = new CompanionBrain({battleOut:()=>exits++},()=> '队长');
  brain.onBattleEnd=()=>rejoins++;
  brain.onEncounter(1);
  brain.onBattleLine('BP|2|0|0|');
  brain.onBattleLine('BE|e0|f1|BE|e2|f0|');
  assert.equal(brain.active,true);
  assert.equal(exits,0);
  brain.onBattleLine('BH|a0|rA|f0|d1|FF|BE|e2|f1|');
  assert.equal(brain.active,false);
  brain.onPlaceSelf();
  brain.onBattleLine('BU');
  assert.deepEqual([exits,rejoins],[1,1]);
  brain.onEncounter(1);
  brain.onBattleLine('BP|A|0|0|');
  brain.onBattleLine('BE|eA|f1|');
  assert.deepEqual([exits,rejoins],[2,2]);
});
