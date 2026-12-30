// node --test game/tests/battle_catch_mount.mjs (Node 24)
import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { BattleUI, CatchHistory, parseBC, planCatch } = await import('../src/ui/battle.ts');
const { Actor, Stage } = await import('../src/ui/battle_movie.ts');
const { CompanionBrain } = await import('../src/companion/brain.ts');
const { autoCatch } = await import('../src/ui/auto_catch.ts');
const { aiMode } = await import('../src/ui/ai_mode.ts');

function makeStatus(petCount, level = 60) {
  return {
    pets: Array(5).fill(null).fill({}, 0, petCount),
    player: { level, charm: 50, atk: 50, maxMp: 100 },
    battlePet: -1,
    items: [],
    magics: [],
    petSkills: [],
  };
}

function makeUnit(no, name, level = 60, gfx = 100250) {
  return {
    no, name, level, gfx, hp: 30, maxHp: 30, flags: 0,
    ride: 0, petName: '', petLevel: 0, petHp: 0, petMaxHp: 0,
  };
}

function makeBattleHarness(owner, helpers, units) {
  const catchTeam = () => ({ owner, helpers });
  const cmds = [];
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    status: owner,
    units,
    myNo: 0,
    bpFlag: 0,
    needPet: true,
    catchTeam,
    onCommand: c => cmds.push(c),
    onCatchBlocked: msg => cmds.push(`BLOCKED:${msg}`),
    sub: { replaceChildren() {} },
    stopCountdown() {},
    log() {},
  });
  const ownerTurn = () => {
    cmds.length = 0;
    ui.runAi(false);
    return [...cmds];
  };
  const partnerTurn = (no) => {
    const sent = [];
    const brain = new CompanionBrain({ status: helpers[no - 1].status, battleCommand: c => sent.push(c) }, () => '主角');
    Object.assign(brain, { myNo: no, units, catchTeam });
    brain.actTurn(0);
    return sent;
  };
  return { ownerTurn, partnerTurn };
}

test.afterEach(() => {
  autoCatch.clearTargets();
  autoCatch.setDex(false);
  autoCatch.set(false);
  aiMode.set(false);
});

test('主角满宠栏：保留指定宠代抓，全队满栏或伙伴不可抓时恢复正常战斗不持续防御', () => {
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.setDex(true);
  autoCatch.setCaughtCheck(() => false);
  autoCatch.addTarget('乌力', 100250);

  const owner = makeStatus(5, 80);
  const helpers = [
    { name: '甲', status: makeStatus(4, 30) },
    { name: '乙', status: makeStatus(4, 80) },
  ];
  const highTarget = { ...makeUnit(10, '乌力', 70), catchRates: [30, 30, 30] };
  const lowTarget = { ...makeUnit(11, '乌力', 20), catchRates: [30, 30, 30] };
  const units = new Map([
    makeUnit(0, '主角', 80),
    makeUnit(1, '甲', 30),
    makeUnit(2, '乙', 80),
    highTarget,
    lowTarget,
  ].map(u => [u.no, u]));

  const { ownerTurn, partnerTurn } = makeBattleHarness(owner, helpers, units);

  // 乙等级够且有空位，正常代抓 70 级指定宠
  assert.deepEqual(ownerTurn(), ['G', 'W|FF|FF']);
  assert.deepEqual(partnerTurn(2), ['T|A|FIX', 'W|FF|FF']);

  // 乙满栏后，70 级乌力超出甲的等级+5 不能抓，应自动跳过并由甲代抓 20 级乌力
  helpers[1].status.pets[4] = {};
  assert.deepEqual(ownerTurn(), ['G', 'W|FF|FF']);
  assert.deepEqual(partnerTurn(1), ['T|B|FIX', 'W|FF|FF']);

  // 20 级乌力不在场，仅剩 70 级乌力且甲等级不够：不能抓时全队恢复攻击，不切手动
  units.delete(11);
  assert.deepEqual(ownerTurn(), ['H|A', 'W|FF|FF']);
  assert.equal(aiMode.on, true);
  assert.deepEqual(partnerTurn(1), ['H|A', 'W|FF|FF']);
  assert.deepEqual(partnerTurn(2), ['H|A', 'W|FF|FF']);
});

test('主角满宠栏：点亮图鉴非指定宠与手动模式下全队均恢复正常战斗不持续防御', () => {
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.setDex(true);
  autoCatch.setCaughtCheck(() => false);

  const owner = makeStatus(5, 80);
  const helpers = [{ name: '甲', status: makeStatus(2, 80) }];
  const wild = makeUnit(10, '乌力', 10);
  const units = new Map([
    makeUnit(0, '主角', 80),
    makeUnit(1, '甲', 80),
    wild,
  ].map(u => [u.no, u]));
  const { ownerTurn, partnerTurn } = makeBattleHarness(owner, helpers, units);

  // 点亮图鉴（非指定宠）主角满栏不代抓、不切手动，全队恢复正常攻击
  assert.deepEqual(ownerTurn(), ['H|A', 'W|FF|FF']);
  assert.equal(aiMode.on, true);
  assert.deepEqual(partnerTurn(1), ['H|A', 'W|FF|FF']);

  // 手动模式下主角满栏即使勾了指定宠，伙伴也不应持续防御，而是正常攻击
  autoCatch.addTarget('乌力', 100250);
  aiMode.set(false);
  assert.equal(planCatch(units, units.get(0), { owner, helpers }, new CatchHistory()), undefined);
  assert.deepEqual(partnerTurn(1), ['H|A', 'W|FF|FF']);

  // 主角有空位时手动模式仍保护目标不打死
  owner.pets[4] = null;
  assert.equal(planCatch(units, units.get(0), { owner, helpers }, new CatchHistory())?.target.no, 10);
  assert.deepEqual(partnerTurn(1), ['G', 'W|FF|FF']);
});

test('战斗中伙伴骑宠血条按 BC 与演出真数据实时渲染，无真数据或落马时隐藏', () => {
  const makeMeterEl = (frame) => ({
    dataset: { f: String(frame) },
    hidden: false,
    children: ['hpl', 'mpt', 'mpl'].map(className => ({ className, style: {} })),
    get childElementCount() { return this.children.length; },
    get lastElementChild() { return this.children[this.children.length - 1]; },
    insertBefore(node, ref) {
      const idx = ref ? this.children.indexOf(ref) : this.children.length;
      this.children.splice(idx < 0 ? this.children.length : idx, 0, node);
    },
  });
  const makeRhpEl = () => ({
    hidden: true,
    children: [{ className: 'hpl', style: {} }],
  });

  // 队长 0 号骑宠 300/600 (50% => 20px)，伙伴 1 号骑宠 150/600 (25% => 10px)，
  // 伙伴 2 号骑宠无真血上限 0/0（隐藏），敌方 10 号骑宠 200/400（隐藏）
  const bc = 'BC|0|'
    + '0|队长||187C7|50|64|64|0|1|贝鲁卡|4C|12C|258|'
    + '1|伙伴甲||187C7|50|64|64|0|1|贝鲁卡|4C|96|258|'
    + '2|伙伴乙||187C7|50|64|64|0|1|贝鲁卡|4C|0|0|'
    + 'A|敌骑||187C7|50|64|64|0|1|贝鲁卡|4C|C8|190|';
  const parsed = parseBC(bc);
  const units = new Map(parsed.map(u => [u.no, u]));
  const unitEls = new Map();
  for (const u of parsed) {
    const actor = new Actor(u.no, 100, 100, u.no < 10 ? 3 : 7, u.hp, u.maxHp, u.petHp, u.petMaxHp);
    unitEls.set(u.no, {
      root: { style: {} },
      hp: makeMeterEl(u.no === 0 ? 26019 : 26014),
      rhp: makeRhpEl(),
      actor,
    });
  }

  const ui = Object.assign(Object.create(BattleUI.prototype), {
    myNo: 0,
    mp: 50,
    status: { player: { maxMp: 100 } },
    units,
    unitEls,
    nix: new Set(),
    mpOf: () => ({ mp: 50, maxMp: 100 }),
  });

  const refresh = () => {
    for (const u of ui.units.values()) ui.drawMeters(u, unitEls.get(u.no));
  };

  refresh();
  assert.equal(unitEls.get(0).rhp.hidden, false);
  assert.match(unitEls.get(0).rhp.children[0].style.width, /\* 20\)/);
  assert.equal(unitEls.get(1).rhp.hidden, false);
  assert.match(unitEls.get(1).rhp.children[0].style.width, /\* 10\)/);
  assert.equal(unitEls.get(2).rhp.hidden, true);
  assert.equal(unitEls.get(10).rhp.hidden, true);

  // 演出中伙伴甲骑宠受 60 点伤害（150 -> 90 / 600 => 6px）
  const stage = new Stage({ sound() {}, other() {}, loadSpr: async () => null });
  for (const [no, ue] of unitEls) stage.actors.set(no, ue.actor);
  stage.play('BD|r1|0|0|d14|p3C|');
  for (let i = 0; stage.playing && i < 200; i++) stage.tick();
  assert.equal(unitEls.get(1).actor.petLife, 90);
  refresh();
  assert.equal(unitEls.get(1).rhp.hidden, false);
  assert.match(unitEls.get(1).rhp.children[0].style.width, /\* 6\)/);

  // 演出中伙伴甲骑宠回复 210 点血（90 -> 300 / 600 => 20px）
  stage.play('BD|r1|0|1|d14|pD2|');
  for (let i = 0; stage.playing && i < 200; i++) stage.tick();
  assert.equal(unitEls.get(1).actor.petLife, 300);
  refresh();
  assert.match(unitEls.get(1).rhp.children[0].style.width, /\* 20\)/);

  // 演出中伙伴甲骑宠血扣到 0 时隐藏骑宠血条
  stage.play('BD|r1|0|0|d1|p1F4|');
  for (let i = 0; stage.playing && i < 200; i++) stage.tick();
  assert.equal(unitEls.get(1).actor.petLife, 0);
  refresh();
  assert.equal(unitEls.get(1).rhp.hidden, true);

  // 下回合 BC 同步最新真数据（伙伴甲落马 ride=-1 保持隐藏，队长骑宠血更新为 450/600 => 30px）
  const nextBc = 'BC|0|'
    + '0|队长||187C7|50|64|64|0|1|贝鲁卡|4C|1C2|258|'
    + '1|伙伴甲||187C7|50|64|64|0|FFFFFFFF|贝鲁卡|4C|0|258|';
  ui.stage = stage;
  ui.onSeen = () => {};
  ui.render = () => refresh();
  ui.checkEnd = () => {};
  ui.downLogged = new Set();
  ui.process(nextBc);
  assert.equal(unitEls.get(0).actor.petLife, 450);
  assert.match(unitEls.get(0).rhp.children[0].style.width, /\* 30\)/);
  assert.equal(unitEls.get(1).rhp.hidden, true);
});
