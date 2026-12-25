import test from 'node:test';
import assert from 'node:assert/strict';
import { afterBattleHeal, healing, quickHeal } from '../src/ui/quick_heal.ts';
import { planClean, dropConfirmed } from '../src/ui/bag_clean.ts';

test('一键补血能从伙伴包里用药，战后自动补不动备用药', async () => {
  const make = name => ({ status: { player: { name, hp: 100, maxHp: 100 }, party: [], magics: [], pets: [], items: [] } });
  const a = make('伙伴'), b = make('队长');
  a.status.party.push(b.status.player);
  b.status.player.hp = 40;
  const potion = { name: '耐久力回复药', memo: '耐久力100前後回复', field: 0, target: 1 };
  a.status.items[9] = { ...potion, field: 1, slot: 9 };
  a.status.items[10] = { ...potion, target: 0, slot: 10 };
  a.status.items[11] = { ...potion, slot: 11 };
  const calls = [];
  a.useItem = (slot, t) => { calls.push([slot, t]); setTimeout(() => b.status.player.hp = 100, 5); };
  const deps = { healers: [a, b], inBattle: () => false, say() {} };
  await quickHeal({ ...deps, auto: true });
  assert.deepEqual(calls, []);
  await quickHeal(deps);
  assert.deepEqual(calls, [[11, 6]]);
});

test('采掘权未完成保护矿石，完成后逐个核对，爪留一个，同名片段受保护', async () => {
  const h = { items: [], drop(i) { const it = this.items[i]; this.items[i] = it.pile > 1 ? { ...it, pile: it.pile - 1 } : null; } };
  h.items[9] = { name: '阿斯玛鲁矿石', pile: 2 };
  h.items[10] = { name: '扬奇洛斯的手爪', pile: 3 };
  h.items[11] = { name: '醒龙奥义的片段', pile: 3 };
  assert.deepEqual(planClean([h]).drops.map(d => d.slot), [10]);
  const { drops } = planClean([h], true);
  assert.deepEqual(drops.map(d => d.count), [2, 2]);
  for (const d of drops) assert.equal(await dropConfirmed(d), true);
  assert.equal(h.items[9], null);
  assert.equal(h.items[10].pile, 1);
  assert.equal(await dropConfirmed(drops[0]), false);
});

test('手动补血先肉再药再精灵，缺气才补气，回气后继续治疗', async () => {
  const player = { hp: 10, maxHp: 100, mp: 10, maxMp: 100 };
  const items = [], calls = [];
  const heal = { field: 0, target: 1, memo: '耐久力20回复' };
  items[9] = { ...heal, name: '耐久力回复药', slot: 9 };
  items[10] = { ...heal, name: '兽肉', slot: 10 };
  items[11] = { ...heal, name: '气力回复药', memo: '气力30回复', slot: 11 };
  items[12] = { ...items[11], slot: 12 };
  const healer = {
    status: { player, pets: [], items, magics: [{ ...heal, slot: 1, mp: 10 }] },
    useItem(slot) {
      calls.push(slot);
      items[slot] = null;
      if (slot >= 11) player.mp += 30;
      else player.hp += 20;
    },
    useMagic() { calls.push('精灵'); player.mp -= 10; player.hp += 25; },
  };
  const deps = { healers: [healer], inBattle: () => false, say() {} };
  await quickHeal(deps);
  assert.deepEqual(calls, [10, 9, '精灵', 11, '精灵']);
  assert.equal(player.hp, 100);
  assert.equal(player.mp, 20);
  await quickHeal(deps);
  assert.ok(items[12]);
});

test('不为没有补血精灵的人消耗气力药', async () => {
  const player = { hp: 40, maxHp: 100, mp: 0, maxMp: 100 };
  const items = [];
  items[9] = { name: '气力回复药', memo: '气力50回复', slot: 9, target: 1, field: 0 };
  const h = { status: { player, pets: [], items, magics: [] }, useItem() { assert.fail('不需要回气'); } };
  await quickHeal({ healers: [h], inBattle: () => false, say() {} });
});

import { meatToSell } from '../src/ui/meat_keep.ts';
test('背包腾位时为持有治愈之水的角色保留各一块配方肉', () => {
  const meats = ['奇宝的肉','格尔顿的肉','奇宝的肉','凯比的肉'].map((name,key) => ({name,key,count:key+1,memo:key===1?'耐久力105前後回复':'耐久力15前後回复',price:1}));
  assert.deepEqual(meatToSell([...meats, {name:'治愈之水'}]).map(x => x.n), [1,3,4]);
  assert.deepEqual(meatToSell(meats).map(x => x.n), [1,2,3,4]);
});

for (const [name, gfx] of [['人龙的肉', 24042], ['羊的肉', 24041], ['鸟的肉', 24042], ['猴子的肉', 24041],
  ['火山拉斯基的肉', 24042], ['火山瑞德宝的肉', 24042], ['火山耶普鲁的肉', 24042], ['火山贝洛波波的肉', 24042]]) {
  test(`任务材料${name}不参与手动、自动补血或批量卖肉`, async () => {
    const meat = { name, gfx, memo: '耐久力85前後回复', field: 0, target: 1, slot: 9, count: 3 };
    const items = [], player = { hp: 10, maxHp: 100 }, calls = [];
    items[9] = meat;
    items[10] = { ...meat, name: '凯比的肉', slot: 10 };
    const h = { status: { items, player, party: [], magics: [], pets: [] },
      useItem(slot) { calls.push(slot); player.hp = 100; } };
    for (const auto of [true, false]) {
      player.hp = 10;
      await quickHeal({ auto, healers: [h], inBattle: () => false, say() {} });
    }
    assert.deepEqual(calls, [10, 10]);
    assert.deepEqual(meatToSell(items.slice(9)).map(x => x.s.slot), [10]);
  });
}

test('海族精工的珊瑚和火山岩归素材，海水和碎片保留任务分类', async () => {
  const { category } = await import('../src/ui/bag_view.ts');
  const item = name => ({ name, type: 16, flags: 0, memo: '' });
  for (const name of ['红色珊瑚', '绿色珊瑚', '蓝色珊瑚', '火山岩']) {
    assert.equal(category(item(name)), 3, name);
  }
  assert.equal(category(item('纯净的海水')), 0);
  assert.equal(category(item('火山岩碎片1')), 0);
});

test('逃跑等归队，超时先补在队成员，晚归队再补，开战取消旧请求', t => {
  t.mock.timers.enable({apis:['setTimeout','Date']});
  let active = false, count = 1;
  const calls = [];
  const schedule = afterBattleHeal(()=>!active, ()=>count<5, ()=>calls.push(count));
  const tick = n => t.mock.timers.tick(n);
  schedule(true);
  tick(1500);
  assert.equal(healing(),true);
  count = 4;
  schedule(false);
  tick(4500);
  assert.deepEqual(calls,[4]);
  count = 5;
  schedule(false);
  tick(500);
  assert.deepEqual(calls,[4,5]);
  schedule(true);
  active = true;
  tick(1500);
  assert.equal(healing(),false);
  assert.deepEqual(calls,[4,5]);
});

test('补血期间归队会排队，部分回血不报已补完，保留备用药', async () => {
  const messages = [], calls = [];
  const player = {name:'阿石',hp:20,maxHp:100,mp:0};
  const meat = {slot:9,name:'小块肉',memo:'耐久力20回复',field:0,target:1};
  const items = [];
  items[9]=meat;
  items[10]={...meat,name:'耐久力回复药',slot:10};
  const healer = {status:{player,items,party:[],pets:[],magics:[]},
    useItem(slot) { assert.equal(slot,9); items[9]=null; player.hp=40; }};
  const schedule = afterBattleHeal(()=>true,()=>false,()=>calls.push('归队'));
  const run = quickHeal({auto:true,upTo:0.8,healers:[healer],inBattle:()=>false,say:s=>messages.push(s)});
  schedule(false);
  await run;
  assert.match(messages.join(''),/阿石剩 40\/100/);
  assert.doesNotMatch(messages.join(''),/已自动补血/);
  await new Promise(resolve=>setTimeout(resolve,550));
  assert.deepEqual(calls,['归队']);
});

test('手动清理全队合留十张通用券，44 号完成才清空，鱼具可整组或单件清空且保留重要道具', async () => {
  const holder = (...items) => ({
    items: [...Array(9).fill(null), ...items.map(([name, pile, gfx = 24104]) => ({ name, pile, gfx }))],
    drop(i) {
      const x = this.items[i];
      this.items[i] = x.pile > 1 ? { ...x, pile: x.pile - 1 } : null;
    },
  });
  const me = holder(['猜拳的参加券', 6], ['超级海主人', 4], ['超级姆依', 1], ['来吉卡（通用）', 5]);
  const mate = holder(['猜谜的参加票', 8], ['超级海主人', 2], ['曼模竿', 2],
    ['猜谜专家的会员证', 1], ['道具交换卷', 1], ['入场卷 A', 1]);
  const team = [me, mate];
  // 自动腾格不传任务状态，不动鱼具和参加券
  assert.deepEqual(planClean(team).drops, []);
  const { lines, drops } = planClean(team, false, false);
  assert.deepEqual(lines.map(l => [l.name, l.keep, l.drop]), [
    ['猜拳券和猜谜票', 10, 4],
    ['超级海主人', 0, 6],
    ['超级姆依', 0, 1],
    ['曼模竿', 0, 2],
  ]);
  assert.deepEqual(drops.map(d => [d.h === mate, d.slot, d.count]), [
    [false, 10, 4],
    [false, 11, 1],
    [true, 9, 4],
    [true, 10, 2],
    [true, 11, 2],
  ]);
  for (const d of drops) assert.ok(await dropConfirmed(d));
  assert.equal(me.items[10], null);
  assert.equal(me.items[11], null);
  assert.equal(mate.items[10], null);
  assert.equal(mate.items[11], null);
  assert.equal(me.items[12].name, '来吉卡（通用）');
  assert.equal(mate.items[12].name, '猜谜专家的会员证');
  assert.deepEqual(planClean(team, false, false).drops, []);
  const done = planClean(team, false, true);
  assert.equal(done.lines.length, 1);
  assert.equal(done.lines[0].drop, 10);
  assert.deepEqual(done.drops.map(d => d.group), [done.lines[0].name, done.lines[0].name]);
});
