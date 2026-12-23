import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { port: '5280' };
globalThis.window = { setInterval: () => 1, setTimeout: () => 1, clearInterval() {}, clearTimeout() {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.Image = class { src = ''; };

function makeNode(tag = 'div') {
  const classes = new Set();
  const attrs = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    hidden: false,
    children: [],
    dataset: {},
    style: { setProperty() {} },
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      toggle(c, on) { if (on === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (on) classes.add(c); else classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
    get childElementCount() { return this.children.length; },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    append(...cs) { this.children.push(...cs); },
    prepend(...cs) { this.children.unshift(...cs); },
    after() {},
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c, ref) {
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx < 0) this.children.push(c); else this.children.splice(idx, 0, c);
      return c;
    },
    get lastElementChild() { return this.children[this.children.length - 1] ?? null; },
    replaceChildren(...cs) { this.children = [...cs]; },
    remove() {},
    getAnimations() { return []; },
    animate() { return { finished: Promise.resolve(), cancel() {} }; },
    querySelector(sel) {
      const m = /^button\[aria-label="(.+)"\]$/.exec(sel);
      if (m) return this.children.find((c) => c.getAttribute?.('aria-label') === m[1]) ?? null;
      if (sel === '.title') return this.children.find((c) => c.className === 'title') ?? null;
      return null;
    },
    getContext() { return { clearRect() {}, drawImage() {} }; },
  };
  return el;
}

globalThis.document = {
  documentElement: makeNode('html'),
  body: makeNode('body'),
  createElement: (tag) => makeNode(tag),
};

const { BattleUI } = await import('../src/ui/battle.ts');

function createManualBattle() {
  const host = makeNode('div');
  const ui = new BattleUI(host);
  const sent = [];
  ui.onCommand = (cmd) => sent.push(cmd);
  ui.status = {
    player: { name: '主角', level: 50, maxMp: 100, atk: 80 },
    battlePet: 0,
    pets: [
      { no: 0, petId: 101, name: '乌力', freeName: '', gfx: 1001, level: 20, hp: 120, maxHp: 120, maxSkill: 7 },
      { no: 1, petId: 202, name: '凯比特', freeName: '', gfx: 1002, level: 20, hp: 110, maxHp: 110, maxSkill: 7 },
    ],
    petState: [1, 1, 0, 0, 0],
    petSkills: [
      [
        { slot: 0, id: 1, field: 0, target: 1, name: '攻击', memo: '普通攻击' },
        { slot: 1, id: 2, field: 0, target: 0, name: '防御', memo: '宠物防御' },
        { slot: 2, id: 3, field: 0, target: 3, name: '全体咆哮', memo: '敌方全体' },
        { slot: 3, id: 4, field: 0, target: 10, name: '复活术', memo: '复活倒下单位' },
      ],
      [
        { slot: 0, id: 1, field: 0, target: 1, name: '攻击', memo: '普通攻击' },
      ],
    ],
    magics: [{ slot: 1, mp: 10, field: 1, target: 1, name: '火精灵', memo: '火' }],
    items: Array(54).fill(null),
    proSkills: [],
    prof: { cls: 0 },
  };
  ui.active = true;
  ui.ending = false;
  ui.myNo = 0;
  ui.bpFlag = 0;
  ui.mp = 50;
  ui.units = new Map([
    [0, { no: 0, name: '主角', gfx: 1, level: 50, hp: 200, maxHp: 200, flags: 0, ride: 0, petName: '', petLevel: 0, petHp: 0, petMaxHp: 0 }],
    [5, { no: 5, name: '乌力', gfx: 1001, level: 20, hp: 120, maxHp: 120, flags: 0, ride: 0, petName: '', petLevel: 0, petHp: 0, petMaxHp: 0 }],
    [10, { no: 10, name: '威伯', gfx: 2001, level: 15, hp: 90, maxHp: 90, flags: 0, ride: 0, petName: '', petLevel: 0, petHp: 0, petMaxHp: 0 }],
    [11, { no: 11, name: '加美', gfx: 2002, level: 15, hp: 90, maxHp: 90, flags: 0, ride: 0, petName: '', petLevel: 0, petHp: 0, petMaxHp: 0 }],
  ]);
  const btn = (label) => ui.slabP.querySelector(`button[aria-label="${label}"]`);
  const isSelected = (label) => {
    const b = btn(label);
    return b.classList.contains('hot') && b.dataset.on === '1' && b.getAttribute('aria-pressed') === 'true';
  };
  return { ui, sent, btn, isSelected };
}

test('手动战斗记住上次宠物技能含攻击，下一轮默认沿用、支持换目标与取消改选，不自动替人物出手', () => {
  const { ui, sent } = createManualBattle();

  // 第 1 回合：不擅自替玩家发出人物指令
  ui.process('BA|0|0');
  assert.equal(ui.phase, 'player');
  assert.deepEqual(sent, []);

  // 人物攻击 10 号敌人 -> 进入宠物阶段，第一次无记忆
  ui.debugClickUnit(10);
  assert.deepEqual(sent, ['H|A']);
  assert.equal(ui.phase, 'pet');
  assert.equal(ui.pending, null);

  // 宠物选择“攻击”打 10 号敌人
  ui.choose({ cmd: 'W', arg: 0, target: 1, kind: 'skill', label: '攻击' });
  ui.debugClickUnit(10);
  assert.deepEqual(sent, ['H|A', 'W|0|A']);
  assert.equal(ui.phase, 'none');

  // 第 2 回合：10 号敌人阵亡，人物自己防御（不自动替人物出手）
  ui.units.get(10).hp = 0;
  ui.units.get(10).flags = 1 << 1;
  ui.process('BA|0|1');
  assert.equal(ui.phase, 'player');
  assert.deepEqual(sent, ['H|A', 'W|0|A']);
  ui.commit('G');

  // 进入宠物阶段：默认沿用“攻击”，且不被 commit 清空，可直接换目标打 11 号敌人
  assert.equal(ui.phase, 'pet');
  assert.equal(ui.pending?.label, '攻击');
  assert.equal(ui.petName.textContent, '攻击');
  assert.equal(ui.petSkillBtn.hidden, true);
  assert.equal(ui.petCancelBtn.hidden, false);
  ui.debugClickUnit(10); // 已阵亡目标不可点
  assert.deepEqual(sent, ['H|A', 'W|0|A', 'G']);
  ui.debugClickUnit(11); // 换目标打 11 号
  assert.deepEqual(sent, ['H|A', 'W|0|A', 'G', 'W|0|B']);

  // 第 3 回合：沿用后可点取消改选其他技能
  ui.process('BA|0|2');
  ui.commit('G');
  assert.equal(ui.phase, 'pet');
  assert.equal(ui.pending?.label, '攻击');
  ui.petCancelBtn.onclick({ stopPropagation() {} });
  assert.equal(ui.pending, null);
  assert.equal(ui.petSkillBtn.hidden, false);
  assert.equal(ui.petCancelBtn.hidden, true);
});

test('免点目标宠物技能也会被记住，下一轮默认沿用但允许改选，点目标或技能名均可释放', () => {
  const { ui, sent } = createManualBattle();

  ui.process('BA|0|0');
  ui.commit('G');
  // 宠物选“防御”(MYSELF) 立即发送
  ui.choose({ cmd: 'W', arg: 1, target: 0, kind: 'skill', label: '防御' });
  assert.deepEqual(sent, ['G', 'W|1|5']);

  // 第 2 回合进入宠物阶段：不擅自自动发，而是停在待确认，可点宠物自己释放
  ui.process('BA|0|1');
  ui.commit('G');
  assert.equal(ui.phase, 'pet');
  assert.equal(ui.pending?.label, '防御');
  assert.deepEqual(sent, ['G', 'W|1|5', 'G']);
  ui.debugClickUnit(10); // 敌方不是 MYSELF 目标，不发
  assert.deepEqual(sent, ['G', 'W|1|5', 'G']);
  ui.debugClickUnit(5); // 点宠物自己释放
  assert.deepEqual(sent, ['G', 'W|1|5', 'G', 'W|1|5']);

  // 第 3 回合：改选敌方全体技能，再下一回合点技能名释放
  ui.process('BA|0|2');
  ui.commit('G');
  ui.petCancelBtn.onclick({ stopPropagation() {} });
  ui.choose({ cmd: 'W', arg: 2, target: 3, kind: 'skill', label: '全体咆哮' });
  assert.equal(sent.at(-1), 'W|2|15');

  ui.process('BA|0|3');
  ui.commit('G');
  assert.equal(ui.pending?.label, '全体咆哮');
  ui.petName.onclick();
  assert.equal(sent.at(-1), 'W|2|15');
});

test('宠物切换与技能失效时不误用旧技能', () => {
  const { ui } = createManualBattle();

  // 先记住 0 号宠物的“攻击”
  ui.process('BA|0|0');
  ui.commit('G');
  ui.choose({ cmd: 'W', arg: 0, target: 1, kind: 'skill', label: '攻击' });
  ui.debugClickUnit(10);

  // 1) 切换到 1 号宠物：不沿用 0 号宠物技能
  ui.status.battlePet = 1;
  ui.process('BA|0|1');
  ui.commit('G');
  assert.equal(ui.phase, 'pet');
  assert.equal(ui.pending, null);

  // 2) 同槽位换了一只不同宠物（petId / name / gfx 变了）：不沿用
  ui.choose({ cmd: 'W', arg: 0, target: 1, kind: 'skill', label: '攻击' });
  ui.debugClickUnit(10);
  ui.status.pets[1] = { no: 1, petId: 303, name: '呼拔拔', freeName: '', gfx: 1003, level: 20, hp: 110, maxHp: 110, maxSkill: 7 };
  ui.process('BA|0|2');
  ui.commit('G');
  assert.equal(ui.pending, null);

  // 3) 技能失效：同槽位技能变成仅地图可用 / 被覆盖成别的技能
  ui.status.battlePet = 0;
  ui.process('BA|0|3');
  ui.commit('G');
  ui.choose({ cmd: 'W', arg: 0, target: 1, kind: 'skill', label: '攻击' });
  ui.debugClickUnit(10);
  ui.status.petSkills[0][0] = { slot: 0, id: 1, field: 2, target: 1, name: '攻击', memo: '仅地图' };
  ui.process('BA|0|4');
  ui.commit('G');
  assert.equal(ui.pending, null);

  // 恢复后记住复活技，但场上无倒下单位 -> 临时无合法目标，不卡在选目标
  ui.status.petSkills[0][0] = { slot: 0, id: 1, field: 0, target: 1, name: '攻击', memo: '普通攻击' };
  ui.process('BA|0|5');
  ui.commit('G');
  ui.units.get(10).flags = 1 << 1;
  ui.units.get(10).hp = 0;
  ui.choose({ cmd: 'W', arg: 3, target: 10, kind: 'skill', label: '复活术' });
  ui.debugClickUnit(10);
  // 下一回合全员存活，无倒下目标
  ui.units.get(10).flags = 0;
  ui.units.get(10).hp = 90;
  ui.process('BA|0|6');
  ui.commit('G');
  assert.equal(ui.pending, null);
});

test('人物选攻击、捕捉、防御、逃跑等动作按钮有明确选中效果并互斥切换', () => {
  const { ui, sent, btn, isSelected } = createManualBattle();

  ui.process('BA|0|0');
  // 初始待选攻击
  assert.equal(isSelected('攻击'), true);
  assert.equal(isSelected('捕捉'), false);
  assert.equal(isSelected('防御'), false);
  assert.equal(isSelected('逃跑'), false);

  // 点捕捉 -> 捕捉选中，攻击取消选中
  btn('捕捉').onclick({ stopPropagation() {} });
  assert.equal(isSelected('捕捉'), true);
  assert.equal(isSelected('攻击'), false);

  // 再点攻击 -> 攻击选中，捕捉取消选中
  btn('攻击').onclick({ stopPropagation() {} });
  assert.equal(isSelected('攻击'), true);
  assert.equal(isSelected('捕捉'), false);

  // 点防御 -> 发出 G，且防御按钮保持选中效果直到下一回合
  btn('防御').onclick({ stopPropagation() {} });
  assert.deepEqual(sent, ['G']);
  assert.equal(isSelected('防御'), true);
  assert.equal(isSelected('攻击'), false);

  // 下一回合开始 -> 防御选中清除，回到攻击
  ui.process('BA|0|1');
  assert.equal(isSelected('防御'), false);
  assert.equal(isSelected('攻击'), true);

  // 点逃跑 -> 发出 E，且逃跑按钮显示选中效果
  btn('逃跑').onclick({ stopPropagation() {} });
  assert.equal(sent.at(-1), 'E');
  assert.equal(isSelected('逃跑'), true);
  assert.equal(isSelected('攻击'), false);
});

test('复活技能只选己方倒下的单位，不能沿用到活人或敌方', () => {
  const { ui } = createManualBattle();
  const p = { cmd: 'W', kind: 'skill', target: 10, arg: 2 };
  assert.equal(ui.canTarget(p, ui.units.get(0)), false);
  ui.units.get(10).flags = 2;
  assert.equal(ui.hasValidTarget(p), false);
  ui.units.get(0).flags = 2;
  assert.equal(ui.hasValidTarget(p), true);
});
