import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = {};
globalThis.location = {port:'5180'};
globalThis.localStorage = {getItem:()=>null,setItem:()=>{}};
const {CompanionManager} = await import('../src/companion/manager.ts');

test('传送失败时不发广场提示，重试到位后只提示一次', async () => {
  const tips = [];
  const m = new CompanionManager({ownerUser:'test', ownerChar:'甲',onChange(){},onQuestRefresh(){},onChat(){},
    isDialogOpen:()=>false,onDoctorTip:t=>tips.push(t)},1);
  let attempts = 0;
  m.ensureOnline = async () => m.online = true;
  m.moveCompTo = async (floor,x,y) => {
    if (++attempts === 1) return false;
    m.compPos = {floor,x,y}; return true;
  };
  m.onQuestFlags([0], [0]);
  assert.equal(attempts,0);
  m.onQuestFlags([1<<15], [0]);
  await new Promise(r=>setTimeout(r,550));
  assert.equal(tips.length,0);
  assert.equal(m.questStepInfo().ready,false);
  const result = await Promise.all([m.spawnAtHome(),m.spawnAtHome()]);
  assert.deepEqual(result,[true,true]);
  assert.equal(attempts,2);
  assert.equal(m.questStepInfo().ready,true);
  await new Promise(r=>setTimeout(r,450));
  assert.equal(tips.length,1);
  m.online=false;
  assert.equal(m.questStepInfo().ready,false);
});
