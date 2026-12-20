import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { ShopUI } = await import('../src/ui/shop.ts');

function shop(gold) {
  const goods = [9, 112].map(key => ({ key, name: '乌力的肉', info: '', price: 500, count: 10 }));
  return Object.assign(Object.create(ShopUI.prototype), { mode: 'sell', buyers: () => [], gold: () => gold, goods, render() {} });
}

test('主角和伙伴一起卖肉可以跨过旧的百万限制，自动售卖也能排队', () => {
  const s = shop(993226);
  s.askSellMeat();
  assert.equal(s.sub, 'meat');
  s.sellNextMeat = () => {};
  s.startAutoSell();
  assert.deepEqual(s.meatQ.map(g => g.key), [9, 112]);
  assert.deepEqual(s.autoGot, { n: 20, gold: 10000 });
});

test('卖完刚好一亿允许，超过一亿时限制整批和单格数量', () => {
  const exact = shop(99990000);
  exact.askSellMeat();
  assert.equal(exact.sub, 'meat');
  const near = shop(99999000);
  near.askSellMeat();
  assert.equal(near.sub, 'rich');
  near.pick(near.goods[0]);
  assert.equal(near.maxCnt(), 2);
  const full = shop(100000000);
  full.pick(full.goods[0]);
  assert.equal(full.sub, 'rich');
});

test('自动卖肉按持有治愈之水的角色保留配方，同队其他角色照常卖', () => {
  const s = shop(0);
  s.buyers = () => [{idx: 0, status: {items: [{name: '治愈之水'}]}}, {idx: 1, status: {items: []}}];
  s.goods.forEach(g => { g.name = '奇宝的肉'; g.info = '耐久力15前後回复'; });
  s.sellNextMeat = () => {};
  s.goods.unshift({ ...s.goods[0], key: 10, info: '耐久力40前後回复' });
  s.startAutoSell();
  assert.deepEqual(s.meatQ.map(g => [g.key, g.count]), [[10,10],[9,9],[112,10]]);
});
