import assert from 'node:assert/strict';
import test from 'node:test';
import { poolPage } from '../src/ui/item_pool.ts';

test('背包第二页保留真实格号、堆叠、禁寄和费用，取空后回退', () => {
  const text = '0|2|寄放店|提示|满|确认|' + '腰带|0|50|21416|防+13|1|10|'.repeat(48);
  const page = poolPage(text + '肉|1|50|21591|说明|14|53|', 1);
  assert.equal(page.pages, 2);
  assert.equal(page.free, 2);
  assert.deepEqual(page.items, [{name:'肉',blocked:true,price:50,gfx:21591,detail:'说明',qty:14,slot:'53'}]);
  assert.equal(poolPage(text, 1).page, 0);
});
test('领取使用实际仓位，兼容有空洞的存档和未分页的旧窗口', () => {
  const page = poolPage('1|寄放店|提示|满|page:10:481:528:48|尖牙之靴|528|0|5000|21717|敏+13|1|');
  assert.deepEqual([page.page, page.pages, page.free, page.items[0].slot], [10,11,47,'528']);
  assert.equal(poolPage('1|店|提示|满|确认|肉|0|1|0|20|说明|3|').items[0].slot, '1');
  assert.equal(poolPage('1|店|提示|满|page:0:0:528:48|').pages, 1);
});

test('选中的伙伴背包和真实道具标记在存取时保留', () => {
  const deposit = poolPage('0|528|店|提示|满|bag:204|尖牙之靴|0|50|21717|敏+13|1|11@47|');
  assert.equal(deposit.bag, 204);
  assert.equal(deposit.items[0].slot, '11@47');
  const draw = poolPage('1|店|提示|满|page:10:528:528:48|尖牙之靴|528@47|0|5000|21717|敏+13|1|');
  assert.equal(draw.items[0].slot, '528@47');
});

test('仓库和带容量背包按真实槽位落格，空格可拖放且越界格禁用', () => {
  const draw = poolPage('1|店|提示|满|page:0:2:528:48|肉|3@101|0|10|21591|说明|2|尖牙之靴|12@205|0|5000|21717|敏+13|1|');
  assert.equal(draw.pages, 11);
  assert.equal(draw.cells.length, 48);
  assert.equal(draw.cells[0].item, null);
  assert.equal(draw.cells[0].slot, 1);
  assert.equal(draw.cells[0].token, -1);
  assert.equal(draw.cells[0].acceptsDrop, true);
  assert.equal(draw.cells[2].item?.name, '肉');
  assert.equal(draw.cells[2].slot, 3);
  assert.equal(draw.cells[2].token, 101);
  assert.equal(draw.cells[2].acceptsDrop, true);
  assert.equal(draw.cells[11].item?.name, '尖牙之靴');
  assert.equal(draw.cells[11].token, 205);

  const deposit = poolPage('0|526|店|提示|满|bag:204:45|尖牙之靴|0|50|21717|敏+13|1|12@47|');
  assert.equal(deposit.bag, 204);
  assert.equal(deposit.bagCap, 45);
  assert.equal(deposit.pages, 1);
  assert.equal(deposit.cells[0].slot, 10);
  assert.equal(deposit.cells[0].item, null);
  assert.equal(deposit.cells[0].acceptsDrop, true);
  assert.equal(deposit.cells[2].slot, 12);
  assert.equal(deposit.cells[2].item?.name, '尖牙之靴');
  assert.equal(deposit.cells[2].token, 47);
  assert.equal(deposit.cells[44].slot, 54);
  assert.equal(deposit.cells[44].acceptsDrop, true);
  assert.equal(deposit.cells[45].slot, 55);
  assert.equal(deposit.cells[45].acceptsDrop, false);
});
