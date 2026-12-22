import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { BattleUI } = await import('../src/ui/battle.ts');
function node() {
  return { children: [], dataset: {}, style: { setProperty() {} }, setAttribute() {},
    append(...c) { this.children.push(...c); }, appendChild(c) { this.append(c); },
    replaceChildren(...c) { this.children = c; } };
}
globalThis.document = { body: node(), createElement: node };
function setup(floor, item) {
  const sent = [];
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    myNo: 0, phase: 'player', battleFloor: floor, itemPage: 0, sub: node(),
    units: new Map([[0, { no: 0, name: '我' }], [15, { no: 15, name: '萨登' }]]),
    status: { player: { level: 119 }, items: Array(54).fill(null) },
    render() {}, onCommand: cmd => sent.push(cmd),
  });
  ui.s.items[12] = { slot: 12, name: '神圣驱魔咒语', gfx: 24055, field: 1, target: 1, level: 0, ...item };
  ui.itemWin();
  const cell = ui.sub.children.find(c => c.dataset.slot === '12');
  return { ui, cell, sent };
}

test('单击战斗道具窗里的咒语，再点敌方萨登，仅发送一次道具指令', () => {
  const { ui, cell, sent } = setup(60312);
  cell.onclick();
  assert.equal(ui.sub.children.length, 0);
  assert.equal(ui.pending.label, '神圣驱魔咒语');
  ui.debugClickUnit(0);
  assert.deepEqual(sent, []);
  ui.debugClickUnit(15);
  ui.debugClickUnit(15);
  assert.deepEqual(sent, ['I|C|F']);
});

test('第一场同名萨登、地图道具和等级不足都不消耗回合', () => {
  for (const item of [{}, { name: '精神结晶', field: 2 }, { name: '药', level: 120 }]) {
    const { ui, cell, sent } = setup(60306, item);
    cell.onclick();
    assert.equal(ui.pending, null);
    assert.equal(ui.phase, 'player');
    assert.deepEqual(sent, []);
    assert.ok(ui.sub.children.length);
  }
});

test('普通战斗药品可点自己，过期道具格不能误发', () => {
  const { ui, cell, sent } = setup(100, { name: '肉', field: 0 });
  cell.onclick();
  ui.debugClickUnit(0);
  assert.deepEqual(sent, ['I|C|0']);
  const stale = setup(100, { name: '肉', field: 0 });
  stale.ui.s.items[12] = null;
  stale.cell.onclick();
  assert.equal(stale.ui.pending, null);
});
