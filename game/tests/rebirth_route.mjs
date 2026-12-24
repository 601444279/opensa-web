import assert from 'node:assert/strict';
import test from 'node:test';
import { rebirthRoute, scoreEvents } from '../src/ui/rebirth_route.ts';

globalThis.window = {};
const { QUESTS, QuestPanel } = await import('../src/ui/quest.ts');
const all = [1,2,4,5,8,12,14,15,16,17,19,22,27,30,31,34,35,38,44,45];
const base = [...all,9,10,11,18,21,29,54,39,40,42,46];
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

test('三村拿勾玉计分，柯尔克领谢礼后才切换采石场', () => {
  const flags = base.filter(n => ![9,29,30,54].includes(n));
  const panel = Object.create(QuestPanel.prototype);
  panel.status = { player: { name:'测试' } };
  const target = c => panel.routeTarget(QUESTS.filter(q => ['e9','lj29'].includes(q.id))
    .map(q => ({q, s:q.state(c)})), c);
  const jade = context(flags, { level:53, floor:1300, now:n=>n===9, has:name=>name==='勾玉' });
  assert.equal(rebirthRoute(jade).score, rebirthRoute(context(flags.filter(n=>n!==12))).score + 1);
  assert.deepEqual(target(jade).step.where, { floor:1200, x:97, y:75, who:'柯尔克村的村姑' });
  const rewarded = context([...flags,9], { level:53, floor:1200 });
  assert.equal(rebirthRoute(rewarded).score, rebirthRoute(jade).score);
  assert.equal(target(rewarded).qid, 'lj29');
});

const progress = (missing = [], items = [], patch = {}) => context(
  [...complete,20,70,71,72,81,82,83,84,85,86,87,98,99,100,101,102,104,105,171,172,173,174,110,111,112,113,114,115,116,175,176]
    .filter(n=>!missing.includes(n)),
  { trans:5, floor:7000, x:47, y:32, pets:[{name:'凯比',trans:2}], compHas:()=>'',
    has:name=>items.includes(name), ...patch });
function route(c) {
  const q=QUESTS.find(q=>q.id===rebirthRoute(c).current.id);
  return Object.create(QuestPanel.prototype).routeTarget([{q,s:q.state(c)}],c);
}
test('计分后继续交斧、拿信和交信，归还心性之镜才离开采石场', () => {
  const axe=progress([18],['哈恩的斧头'],{now:n=>n===18});
  assert.equal(route(axe).step.where.who,'樵夫巴尔');
  assert.equal(route(progress([21],[],{now:n=>n===21})).step.where.who,'沙拉');
  assert.equal(route(progress([21],['给双亲的信'],{now:n=>n===21})).step.where.who,'吉德');
  const mirror=progress([29,54],['心性之镜'],{floor:31907,now:n=>n===54});
  assert.equal(route(mirror).step.where.floor,31907);
  assert.equal(route(progress([54],['心性之镜'])).step.where.floor,30600);
  for (const c of [axe,progress([21]),mirror,progress([54]),progress()]) assert.equal(rebirthRoute(c).score,20);
});
test('报告、加工投掷石、地戒指和战士装备均有领奖目标', () => {
  assert.equal(route(progress([],['飞龙研究报告'])).step.where.floor,7016);
  assert.equal(route(progress([85])).step.where.floor,60016);
  assert.equal(route(progress([85],['奇特的石头'])).step.where.who,'流浪铸造师');
  assert.equal(route(progress([104,105])).step.where.who,'英嘉');
  assert.equal(route(progress([105])).step.where.who,'汉斯');
});
test('卷轴两种顺序均保留救团长、牢房领石及还石，旧档还石后不重复', () => {
  for (const n of [172,173]) {
    assert.equal(route(progress([n],[],{now:i=>i===n})).step.where.floor,700);
  }
  for (const floor of [60082,60083]) {
    assert.equal(route(progress([],[],{floor})).step.where.floor,floor);
    assert.equal(route(progress([],['威灵石'],{floor})).step.where.floor,7129);
  }
  assert.equal(route(progress([],['威灵石'],{floor:60101})).step.where.floor,60101);
  assert.equal(rebirthRoute(progress()).current.id,'tshards');
});
test('可选奖励只在事件变化时提示，不因重复同步、登录或跳过兑换阻塞主线', () => {
  const panel=Object.create(QuestPanel.prototype), hints=[];
  Object.assign(panel,{ box:{hidden:true}, updateTracker:()=>{}, onPreparation:s=>hints.push(s) });
  let flags=Array(8).fill(0);
  panel.setFlags(flags,[]);
  for (const [n,label] of [[63,'龙王'],[83,'交宠前'],[82,'铠甲'],[102,'料理'],[111,'火魔法'],[116,'水魔法']]) {
    flags=flags.slice(); flags[n>>5]|=1<<(n&31);
    panel.setFlags(flags,[]); panel.setFlags(flags,[]);
    assert.ok(hints.at(-1).includes(label));
  }
  panel.got=false; panel.setFlags(flags,[]);
  assert.equal(hints.length,6);
  assert.equal(rebirthRoute(progress([],['尼斯特产','白萝卜'])).current.id,'tshards');
});

test('主线无需追踪就显示下一步、地点和提示，四个宝珠随进度更新', t => {
  const panel = Object.create(QuestPanel.prototype);
  panel.floorName = n => n === 6000 ? '奇努伊村' : '萨伊那斯野外';
  const old = globalThis.document;
  t.after(() => { globalThis.document = old; });
  globalThis.document = { createElement: () => ({}) };
  const show = (q, c) => {
    const lines = [];
    panel.appendMainStep({ append: el => lines.push(el.textContent) }, { q, s: q.state(c) });
    return lines.join('\n');
  };
  const q = QUESTS.find(q => q.id === 'ls45');
  assert.match(show(q, context([])), /找学者要结晶石\n奇努伊村 · 村子的学者（58,44）/);
  assert.match(show(q, context([], { has: n => n === '结晶石' })), /打地的宝珠（还差 4 颗）\n萨伊那斯野外（633,376）\n带着结晶石/);
  assert.match(show(q, context([], { has: () => true })), /四颗宝珠交给学者/);
  assert.equal(show(q, context([45])), '');
  for (const trans of [0, 5]) {
    const c = context([], { trans, floor: 6000, equipped: () => false, seen: () => false, compHas: () => '' });
    for (const { id } of rebirthRoute(c).steps) {
      const task = QUESTS.find(q => q.id === id);
      if (['todo','doing'].includes(task.state(c).kind)) assert.ok(show(task, c), id);
    }
  }
});
