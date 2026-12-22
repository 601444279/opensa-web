import assert from 'node:assert/strict';
import test from 'node:test';
import { rebirthRoute, scoreEvents } from '../src/ui/rebirth_route.ts';

globalThis.window = {};
const { QUESTS, QuestPanel } = await import('../src/ui/quest.ts');
const all = [1,2,4,5,8,12,14,15,16,17,19,22,27,30,31,34,35,38,44,45];
const base = [...all,39,40,42,46];
const complete = [...base,63,136,208,209,210,211,212];
function context(flags, patch = {}) {
  return { name: '测试', level: 140, trans: 1, end: n => flags.includes(n), now: () => false,
    memo: () => [], has: () => false, pets: [], count: () => 5, ...patch };
}
test('20项各计一次，萨顿兼容旧档，猜谜44计分且不需要47', () => {
  assert.deepEqual(Object.values(scoreEvents).sort((a,b)=>a-b), all);
  for (const n of all) assert.equal(rebirthRoute(context(all.filter(x=>x!==n))).score,19);
  assert.equal(rebirthRoute(context([...all,13,47])).score,20);
  assert.equal(rebirthRoute(context([13,14,47])).score,1);
  for (const trans of [0,1,2,3,4,5]) {
    const {steps} = rebirthRoute(context([], {trans}));
    for (const s of steps) assert.ok(QUESTS.some(q=>q.id===s.id),s.id);
    assert.equal(steps.filter(s=>scoreEvents[s.id]).length,20);
    assert.ok(!steps.some(s=>s.id==='l47'));
  }
});
test('先接救孙女，辨认五种勾玉，交龙王后以实际兑换为准', () => {
  const stage = {now:n=>n===63, memo:()=>Array(5).fill('第一块')};
  assert.equal(rebirthRoute(context(base)).current.id,'lb63');
  assert.equal(rebirthRoute(context(base,stage)).current.id,'lbJade');
  stage.memo=()=>Array.from('一二叁四五',k=>'第'+k+'块');
  assert.equal(rebirthRoute(context(base,stage)).current.id,'lb63');
  assert.equal(rebirthRoute(context([...base,63,208,209,210,211])).current.id,'lbJade');
  assert.equal(rebirthRoute(context(complete.filter(n=>n!==136))).current.id,'l136');
  assert.equal(rebirthRoute(context(complete)).current.id,'ttrans');
});
test('主线追踪到140级，检查主角奖励及剩余点，保留守护兽导航', () => {
  const panel=Object.create(QuestPanel.prototype);
  panel.status={skillUpPoints:0};
  panel.rebirth=(20<<16)+130;
  const c=context(complete);
  const q=QUESTS.find(q=>q.id==='ttrans');
  const target=(patch={})=>panel.routeTarget([{q,s:q.state(c)}],{...c,...patch});
  assert.match(target({level:139}).step.text,/140/);
  assert.match(target({ownItems:{count:()=>4}}).step.text,/未带齐/);
  panel.status.skillUpPoints=3;
  assert.match(target().step.text,/分配/);
  panel.status.skillUpPoints=0;
  assert.match(target().step.text,/水的守护兽/);
  assert.equal(target().step.where.floor,32004);
});
