import assert from 'node:assert/strict';
import test from 'node:test';
import { LATE_TRANS_QUESTS } from '../src/ui/quest_late_trans.ts';
import { LATE_TRANS6_QUESTS } from '../src/ui/quest_late_trans6.ts';

const full = 20 * 0x8421;
function step(id, floor, now = [], end = [], items = [], extra = {}) {
  const q = [...LATE_TRANS_QUESTS, ...LATE_TRANS6_QUESTS].find(q => q.id === id);
  return q.state({ floor, level: 140, trans: 5, pets: [], maley: [full, full, full],
    now: n => now.includes(n), end: n => n === 4 || end.includes(n),
    has: name => items.includes(name), count: name => +items.includes(name),
    compHas: () => '', memo: () => [], ...extra }).step;
}
const position = ({where: w}) => [w.floor, w.x, w.y];
test('达那长老和真红相邻，火仪式只指真红，接取后找不死鸟再去伊拉', () => {
  const start = step('tfire', 5106);
  assert.deepEqual(position(start), [5106, 26, 15]);
  assert.match(start.text, /真红.*26,15/);
  assert.equal(step('tfire', 5106, [40]).where.floor, 20309);
  assert.deepEqual(position(step('tfire', 20309, [40], [], ['不死鸟的羽毛[火]'])), [30016, 26, 30]);
  assert.equal(step('tfire', 30016, [], [40]), undefined);
});
test('四精灵正常地图随版本切换，缺骨头时直接指向对应战斗图', () => {
  const end = [81,63,111,115,116,136,174,52];
  const powers = Array.from('地水火', e=>e+'精灵的力量');
  for (const pure80 of [false,true]) {
    const wind = step('t175',703,[175],end,powers,{pure80});
    assert.equal(wind.where.floor,pure80?7450:7449);
    assert.ok(wind.tip.includes(String(wind.where.floor)));
    for (let i=0; i<4; i++) {
      const next=step('t175',i===0?8514:703,[175,176],end,[],{pure80,palaceCount:id=>+(id!==20605+i)});
      assert.equal(next.where.floor,8514+i);
    }
  }
});

test('暗灵试炼进入隔开的第一区先找入口试炼者', () => {
  assert.deepEqual(position(step('tjob',8221,[146],[],[],{x:6,y:27})),[8221,7,3]);
  assert.deepEqual(position(step('tjob',8221,[146],[],[],{x:64,y:4})),[8221,68,28]);
});

test('交四种力量前提示赶鼠，入牢后按加料大福和钥匙切换目标', () => {
  const end = [81,63,111,115,116,136,174,52];
  const before = step('t175',8518,[175],end,Array.from('地水火风',e=>e+'精灵的力量'));
  assert.match(before.text,/赶鼠.*雷尔/);
  assert.match(before.tip,/另一角色.*不可思议的贝壳.*71,97.*292,61.*大福.*随机/);
  const cell = id=>step('t175',8513,[175,176],end,[],{y:9,palaceCount:n=>+(n===id)});
  assert.deepEqual(position(cell(0)),[8513,24,5]);
  assert.match(cell(20611).text,/另一角色/);
  assert.deepEqual(position(cell(20609)),[8513,23,16]);
});
test('巨石像按手持珠子换目标，入口机关和内侧落点分开处理', () => {
  const end = [81,63,111,115,116,136,174,52];
  const earth = (items,extra={}) => step('t175',60101,[175],end,items,{x:6,y:31,...extra});
  assert.equal(step('t175',708,[175],end).where.floor,7129);
  assert.equal(step('t175',708,[175],end,['启动石']).where.floor,708);
  for (const [i,y] of [41,39,35,27,5].entries()) {
    const items = i===0 ? [] : ['石像'+'绿蓝红黄'[i-1]+'珠'];
    assert.equal(earth(items).where.y,y);
  }
  assert.match(earth(['石像黄珠'],{palaceCount:id=>+(id===19554)}).text,/假珠/);
  assert.equal(earth([],{x:15,y:32}).where.x,47);
  assert.equal(earth([],{x:22,y:5}).where.x,10);
});
