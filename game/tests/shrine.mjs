import { shrineWindow } from '../src/net/session.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShrineSeen, drawResult, highlights } from '../src/ui/shrine.ts';

test('神社旧档静默，任务宠两池一次，升级、转生同时开放多只，后续快照不重复', () => {
  const seen=new ShrineSeen();
  const old=[4*4+2,741*4+1], tiger=194*4+3, horse=902*4+1, points=813*4+2;
  assert.deepEqual(seen.update(old),[]);
  assert.deepEqual(seen.update([...old,tiger]),[tiger]);
  assert.deepEqual(seen.update([...old,tiger,horse,points]),[horse,points]);
  assert.deepEqual(seen.update(old),[]);
  assert.deepEqual(seen.update([points,tiger,horse,...old]),[]);
  assert.deepEqual(new ShrineSeen().update([tiger]),[]);
});
test('神社只为已扣除的卡或积分播动画，保留实际品质、代收和部分十连结果',()=>{
  for(const s of ['积分不足，本次需要200积分。','全队没有当前转数可用的来吉卡。','已抽0次，扣0积分，剩余200积分。全队背包已满。','积分 10/50/300']) assert.equal(drawResult(s),undefined);
  assert.deepEqual(drawResult('【稀有】宠物 · 葛雷洛比 · 代收 队友\n小白使用了1张来吉卡（通用）。\n全队还可使用1张来吉卡。'),{card:true,rewards:[{name:'宠物 · 葛雷洛比',grade:1}]});
  assert.deepEqual(drawResult('【极品】替身娃娃 Lv3\n已抽1次，扣20积分，剩余180积分。全队背包已满，剩余次数不扣分。'),{card:false,rewards:[{name:'替身娃娃 Lv3',grade:2}]});
  assert.equal(drawResult('装备 · 手环\n'.repeat(10)+'已抽10次，扣200积分，剩余0积分。').rewards.length,10);
});


test('神社结果图号跟随发奖行，保留代收、重复改领和实际抽数', () => {
  const rows = [
    '@gfx-100330:宠物 · 金格萨贝鲁 · 代收 小白',
    '@gfx24309:【稀有】重复换补给 · 物品',
    '@gfx0:1000 石币',
    '@gfx24309:物品',
    '已抽4次，扣80积分，剩余120积分。全队宠位已满，剩余次数不扣分。',
  ];
  const w = shrineWindow(rows.join('\n'));
  assert.deepEqual(w.prizeArt, [-100330,24309,0,24309]);
  assert.equal(drawResult(w.text).rewards.length,4);
  assert.ok(!w.text.includes('@gfx'));
  assert.ok(w.text.includes('代收 小白'));
  assert.ok(w.text.includes('重复换补给'));
  assert.deepEqual(shrineWindow('积分不足'),{text:'积分不足'});
});

test('十连仅逐个放大实际极品，重复图号按抽次保留，单抽和旧结算不变',()=>{
  const rewards=[0,2,1,2,2].map(grade=>({grade}));
  assert.deepEqual(highlights(rewards,[0,21064,-100330,-104058,21064]).map(s=>s.i),[1,3,4]);
  assert.deepEqual(highlights(rewards),[]);
  assert.deepEqual(highlights([{grade:2}],[-104058]),[]);
  assert.deepEqual(highlights([{grade:1},{grade:0}],[-100330,0]),[]);
});

test('神社奖品分隔符转码不改变宠物名和代收人', () => {
  const w = shrineWindow('@gfx-100330:【稀有】宠物 路 迪加 路 代收 小路');
  assert.equal(w.text, '【稀有】宠物 · 迪加 · 代收 小路');
  assert.deepEqual(w.prizeArt, [-100330]);
});

test('来吉卡十连按已发奖励结算，部分完成时不多报', () => {
  for (const n of [1,3,10]) {
    const result = drawResult('宠物 · 测试\n'.repeat(n) + `已抽${n}次，扣${n}张来吉卡，剩余${10-n}张。`);
    assert.equal(result.card,true);
    assert.equal(result.rewards.length,n);
  }
  assert.equal(drawResult('奖励\n已抽1次，扣10张来吉卡，剩余0张。'),undefined);
});

test('神社两池余额和保底分列，六转沿用补缺提示，未知菜单回退原对话', async () => {
  const {shrineMenu} = await import('../src/ui/shrine_menu.ts');
  const choices = ['抽一次（20积分）','十连抽（200积分）','使用来吉卡（1张）'];
  const first = ['神社 · 180积分　保底剩余（优/稀/极）','积分 10/30/280　通用卡 10/32/230','两池极品各0.5%，转生保留次数',...choices];
  const menu = shrineMenu([...first,'兑换背包里的长毛象签','来吉卡十连（10张） · 可用10张']);
  assert.deepEqual(menu.pools,[['10','30','280'],['10','32','230']]);
  assert.deepEqual([menu.points,menu.cards,menu.ticket],[180,10,true]);
  const six = shrineMenu(['神社交换所 · 积分 0','普通抽奖：宠物40%  装备35%  道具25%','还有缺件时，最多再抽3次必得新宠或新装备',...choices,'来吉卡十连（10张） · 可用0张']);
  assert.deepEqual([six.points,six.cards,six.pools],[0,0,undefined]);
  assert.match(six.note,/再抽3次/);
  assert.equal(shrineMenu([...first,'新增选项']),undefined);
  assert.equal(drawResult('奖励\n已抽1次，扣0积分，剩余0积分。'),undefined);
});
