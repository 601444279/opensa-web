import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};

const { QUESTS, QuestPanel } = await import('../src/ui/quest.ts');
const { lateGuides } = await import('../src/ui/quest_late_trans.ts');
const { preparation } = await import('../src/ui/quest_prep.ts');
const { autoCatch } = await import('../src/ui/auto_catch.ts');
const { aiMode } = await import('../src/ui/ai_mode.ts');
const { BattleUI, CatchHistory, planCatch } = await import('../src/ui/battle.ts');

const baseFlags = [1, 2, 4, 5, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 21, 22, 27, 29, 30, 31, 34, 35, 38, 39, 40, 42, 44, 45, 46, 54, 63, 136, 208, 209, 210, 211, 212];

function ctx(flags = [], patch = {}) {
  return {
    name: '测试',
    level: 100,
    trans: 1,
    floor: 1000,
    x: 50,
    y: 50,
    hp: 100,
    maxHp: 100,
    learnride: 0,
    gold: 0,
    companion: null,
    end: n => flags.includes(n),
    now: () => false,
    has: () => false,
    count: () => 5,
    memo: () => [],
    pets: [],
    seen: () => false,
    compHas: () => '',
    equipped: () => false,
    ...patch,
  };
}

test('伊甸园与漆黑转生指引按前置权限隔离，不混淆练级和转生路线', () => {
  // 1. 未开伊甸(81)但已做四精灵(39/40/42/46)：90~119 级走漆黑洞窟，120~139 级走泪之海
  assert.equal(lateGuides(96, { eden: false, dark: true, trans: 1 })[0].where.floor, 32004);
  assert.equal(lateGuides(125, { eden: false, dark: true, trans: 1 })[0].where.floor, 817);

  // 2. 已开伊甸(81)：96~99 级保持在伊甸斯洛克洞窟，不混回漆黑洞窟主推荐
  const eden97 = lateGuides(97, { eden: true, dark: true, trans: 5 });
  assert.equal(eden97[0].where.floor, 60059);
  assert.equal(eden97[1]?.where.floor, 32002);

  // 3. 六转后未重做四精灵和伊甸寻根：90~119 级不误推漆黑洞窟或伊甸，140 级不误推漆黑转生
  const panel = Object.create(QuestPanel.prototype);
  panel.status = { skillUpPoints: 0 };
  panel.rebirth = (20 << 16) + 130;
  const c6 = ctx([], { trans: 6, level: 96, count: () => 0 });
  const r6 = panel.routeTarget(QUESTS.map(q => ({ q, s: q.state(c6) })), c6);
  assert.equal(r6.step.where.floor, 8004);
  assert.match(lateGuides(140, { eden: false, dark: false, trans: 6 })[0].text, /六转满级/);

  // 4. 0~5 转主线练级时，有四精灵无伊甸仍走漆黑洞窟 4 楼，无四精灵无伊甸回落史东尔洞窟
  const ttrans = QUESTS.find(q => q.id === 'ttrans');
  const cDark = ctx(baseFlags, { level: 100 });
  assert.equal(panel.routeTarget([{ q: ttrans, s: ttrans.state(cDark) }], cDark).step.where.floor, 32004);
  const cNoDark = ctx(baseFlags.filter(n => ![39, 40, 42, 46].includes(n)), { level: 100 });
  assert.equal(panel.routeTarget(QUESTS.map(q => ({ q, s: q.state(cNoDark) })), cNoDark).step.where.floor, 3413);
  assert.equal(lateGuides(100, { eden: false, dark: false, trans: 1 })[0].where.floor, 8004);
});

test('四宝玉提交步骤说明结晶石与学者轮换位置，准备清单包含结晶石', () => {
  const ls45 = QUESTS.find(q => q.id === 'ls45');
  const held = new Set(['结晶石', '地的宝珠', '水的宝珠', '火的宝珠', '风的宝玉']);
  const c = ctx([], { level: 90, has: n => held.has(n), count: n => (held.has(n) ? 1 : 0) });
  const st = ls45.state(c);
  assert.equal(st.kind, 'doing');
  assert.match(st.step.text, /四颗宝珠交给学者/);
  assert.match(st.step.tip, /结晶石/);
  assert.match(st.step.tip, /卡鲁它那村.*53,101/);
  assert.match(st.step.tip, /玛丽娜丝渔村.*44,39/);
  assert.match(st.step.tip, /达那村.*5105,14,3/);
  assert.match(preparation('ls45', c), /结晶石 1\/1/);
});

test('不限级模式可正常捕捉波拉山顶 90~105 级雷龙，且单场只抓一只', () => {
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.setDex(false);
  autoCatch.clearTargets();
  try {
    const gfx = 100354; // 斯天多斯（金雷龙），波拉山顶通道 5508 Lv90~105
    autoCatch.addTarget('斯天多斯', gfx);
    // 切换为「任务·不限级」
    if (autoCatch.isTrain('斯天多斯', gfx)) autoCatch.toggleTrain('斯天多斯', gfx);
    assert.equal(autoCatch.wants('斯天多斯', gfx, 105), true);

    const owner = {
      pets: Array(5).fill(null).fill({}, 0, 1),
      player: { level: 100, charm: 100, quick: 200, luck: 0 },
      battlePet: -1,
      items: [],
      magics: [],
      petSkills: [],
    };
    const me = { no: 0, name: '主角', level: 100, gfx: 100000, hp: 500, maxHp: 500, flags: 0 };
    const t1 = { no: 10, name: '斯天多斯', level: 105, gfx, hp: 200, maxHp: 1000, flags: 0, catchRates: [30] };
    const t2 = { no: 11, name: '斯天多斯', level: 100, gfx, hp: 200, maxHp: 1000, flags: 0, catchRates: [30] };
    const units = new Map([[0, me], [10, t1], [11, t2]]);
    const team = { owner, helpers: [] };
    const history = new CatchHistory();

    const p1 = planCatch(units, me, team, history);
    assert.ok(p1);
    assert.equal(p1.target.no, 10);

    // 单场抓到第一只后即停止再抓第二只
    history.record('BT|a0|rA|f1|', units, 0);
    units.delete(10);
    assert.equal(planCatch(units, me, team, history), undefined);

    t2.level = 90;
    me.level = owner.player.level = 84;
    assert.equal(planCatch(units, me, team, new CatchHistory()), undefined);
    me.level = owner.player.level = 85;
    assert.equal(planCatch(units, me, team, new CatchHistory())?.target.no, 11);

    // 确保 BattleUI 与上述流程兼容
    assert.equal(typeof BattleUI, 'function');
  } finally {
    autoCatch.clearTargets();
  }
});

test('漆黑18楼两条走廊都能到布林帖斯遇敌区', {skip:!process.env.SA_MAP_URL}, async () => {
  const {resolveZoneTarget} = await import('../src/ui/pokedex.ts');
  const {x,y} = resolveZoneTarget({fl:32018,x:30,y:30});
  const {w,block} = await (await fetch(process.env.SA_MAP_URL+'/api/map/32018.json')).json();
  assert.equal(block[30*w+30],1);
  for(const [sx,tx] of [[17,x],[43,39]]) {
    const seen=new Set([13*w+sx]);
    for (const i of seen) for (const j of [i-1,i+1,i-w,i+w]) if(block[j]===0) seen.add(j);
    assert.ok(seen.has(y*w+tx));
  }
});
