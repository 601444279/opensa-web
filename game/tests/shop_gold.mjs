import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { ShopUI } = await import('../src/ui/shop.ts');

function shop(gold) {
  const goods = [9, 112].map(key => ({ key, name: '乌力的肉', info: '', price: 500, count: 10 }));
  return Object.assign(Object.create(ShopUI.prototype), { mode: 'sell', buyers: () => [], gold: () => gold, goods, render() {} });
}

test('主角和伙伴一起卖肉可以跨过旧的百万限制，手动确认后才排队', () => {
  const s = shop(993226);
  s.askSellMeat();
  assert.equal(s.sub, 'meat');
  s.sellNextMeat = () => {};
  s.startSellMeat();
  assert.deepEqual(s.meatQ.map(g => g.key), [9, 112]);
  assert.equal(s.meatTotal(), 10000);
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

test('对话只开菜单或售卖列表，主角与伙伴的肉都等玩家选择', () => {
  const s = shop(0), replies = [];
  const items = [];
  items[9] = { name: '乌力的肉', memo: '', pile: 10 };
  Object.assign(s, { box: {}, onOpenChange() {}, memberName: () => '队友',
    status: {items}, onReply: (_, __, data) => replies.push(data) });
  const text = '1|1|0|肉店|你好|卖什么|钱满|确定|乌力的肉|0|500|1||9|10|奇宝的肉|0|50|2||112|7|';
  for (const type of [6, 7, 8]) {
    s.handle({ type, text: type === 6 ? '道具店|你好' : text });
    assert.deepEqual(replies, []);
    assert.deepEqual(s.meatQ, []);
  }
  s.pick(s.goods[1]);
  assert.equal(s.sub, 'qty');
  assert.deepEqual(replies, []);
  s.cnt = 2;
  s.commit();
  assert.deepEqual(replies, ['112|2']);
  assert.deepEqual(s.goods.map(g => g.count), [10,5]);
});
