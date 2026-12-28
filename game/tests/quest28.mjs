import assert from 'node:assert/strict';
import test from 'node:test';
import { MISSING_QUESTS } from '../src/ui/quest_missing.ts';
import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';
import { QuestHistory } from '../src/ui/quest_history.ts';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
};
globalThis.window = globalThis.window ?? {};

const m35 = MISSING_QUESTS.find((q) => q.id === 'm35');
const m35repeat = MISSING_QUESTS.find((q) => q.id === 'm35repeat');
const ld82 = LATE_REGION_QUESTS.find((q) => q.id === 'ld82');
const ld83 = LATE_REGION_QUESTS.find((q) => q.id === 'ld83');

function baseCtx(over = {}) {
  const { items = [], ownItems: own = items, memos = [], ownMemos = memos, ...rest } = over;
  return {
    name: '测试主角',
    level: 1,
    floor: 100,
    x: 230,
    y: 180,
    gold: 0,
    pets: [],
    end: () => false,
    now: () => false,
    equipped: () => false,
    has: (n) => items.includes(n),
    count: (n) => items.filter((i) => i === n).length,
    memo: (n) => (n === '白萝卜' ? memos : []),
    ownItems: {
      has: (n) => own.includes(n),
      count: (n) => own.filter((i) => i === n).length,
      memo: (n) => (n === '白萝卜' ? ownMemos : []),
    },
    compHas: () => '',
    seen: () => false,
    ...rest,
  };
}

test('卡坦愿望：1 级可接且宠物不限等级，交鲨鱼后无缝衔接交鸡缺口', () => {
  const c1 = baseCtx({ level: 1, now: (n) => n === 35, pets: [{ name: '加格', level: 38 }, { name: '邦恩吉', level: 22 }] });
  assert.match(m35.state(c1).step.text, /把加格、邦恩吉交给卡坦/);
  assert.match(m35.state(c1).step.tip, /1 级可接.*不限等级/);

  // 交完鲨鱼（end(35)）后立刻衔接第二轮交鸡，按实际缺口提示，无需先对话
  const c2 = baseCtx({ end: (n) => n === 35, pets: [] });
  assert.equal(m35.state(c2).kind, 'done');
  assert.equal(m35repeat.state(c2).kind, 'todo');
  assert.match(m35repeat.state(c2).step.text, /收集火鸡、奇宝/);
  assert.doesNotMatch(m35repeat.state(c2).step.text, /了解第二轮/);

  // 已有高阶火鸡、只缺奇宝
  const c3 = baseCtx({ end: (n) => n === 35, pets: [{ name: '火鸡', level: 45 }] });
  assert.equal(m35repeat.state(c3).kind, 'todo');
  assert.match(m35repeat.state(c3).step.text, /收集奇宝/);
  assert.doesNotMatch(m35repeat.state(c3).step.text, /火鸡/);

  // 火鸡+奇宝凑齐直接变 doing 去交卡坦
  const c4 = baseCtx({ end: (n) => n === 35, pets: [{ name: '火鸡', level: 45 }, { name: '奇宝', level: 15 }] });
  assert.equal(m35repeat.state(c4).kind, 'doing');
  assert.match(m35repeat.state(c4).step.text, /把火鸡、奇宝交给卡坦/);

  // 第二批支持材料克克洛斯
  const c5 = baseCtx({
    end: (n) => n === 35,
    items: ['火难的戒指'],
    pets: [{ name: '霍尔克', level: 36 }, { name: '材料克克洛斯', level: 26 }],
  });
  assert.equal(m35repeat.state(c5).kind, 'doing');
  assert.match(m35repeat.state(c5).step.text, /把霍尔克、克克洛斯交给卡坦，换朵拉比斯/);
});

test('卡坦愿望重复领奖：领过朵拉比斯后再次开启新一轮不被旧记录覆盖为已完成', async () => {
  const { QuestPanel } = await import('../src/ui/quest.ts');
  const panel = Object.create(QuestPanel.prototype);
  panel.history = new QuestHistory();
  panel.habitats = 0;

  const h = panel.history.forPlayer('卡坦测试');
  h.set('m35repeat', '朵拉比斯');

  // 未开启新一轮时，按历史归档为 done
  const idle = baseCtx({ name: '卡坦测试', end: (n) => n === 35, pets: [] });
  assert.equal(panel.rows(idle).find((r) => r.q.id === 'm35repeat').s.kind, 'done');

  // 再次凑齐火鸡+奇宝时，恢复 doing 指引去交宠
  const ready = baseCtx({
    name: '卡坦测试',
    end: (n) => n === 35,
    pets: [{ name: '火鸡', level: 12 }, { name: '奇宝', level: 12 }],
  });
  const readyRow = panel.rows(ready).find((r) => r.q.id === 'm35repeat');
  assert.equal(readyRow.s.kind, 'doing');
  assert.match(readyRow.s.step.text, /火鸡、奇宝/);

  // 再次持有火难的戒指时，恢复 doing 指引交霍尔克、克克洛斯换朵拉比斯
  const ringed = baseCtx({
    name: '卡坦测试',
    end: (n) => n === 35,
    items: ['火难的戒指'],
    pets: [{ name: '霍尔克', level: 15 }],
  });
  const ringedRow = panel.rows(ringed).find((r) => r.q.id === 'm35repeat');
  assert.equal(ringedRow.s.kind, 'doing');
  assert.match(ringedRow.s.step.text, /收集克克洛斯/);
});

test('席格战斗前 19718 黑色的旗：无旗提示打不良少年，60044 指回 60043，伙伴持旗先取回', () => {
  const pair = [{ petId: 905, name: '雷尔胖', level: 1 }, { petId: 786, name: '波波顿', level: 1 }];
  const mk = (over) => baseCtx({
    pets: pair,
    end: (n) => n === 81,
    now: (n) => [71, 82, 83].includes(n),
    items: ['不可思议的贝壳'],
    ownItems: ['不可思议的贝壳'],
    ...over,
  });

  // 60041~60043 无旗：提醒先打不良少年拿黑色的旗
  const f1 = ld83.state(mk({ floor: 60041 })).step;
  assert.match(f1.text, /黑色的旗/);
  assert.match(f1.tip, /19718/);
  assert.deepEqual([f1.where.floor, f1.where.x, f1.where.y], [60044, 8, 7]);

  // 60044 无旗：该层无遇敌，指回 60043 (35,34)
  const f4 = ld83.state(mk({ floor: 60044 })).step;
  assert.match(f4.text, /回地下通道 3 层.*黑色的旗/);
  assert.deepEqual([f4.where.floor, f4.where.x, f4.where.y], [60043, 35, 34]);

  // 旗子在伙伴身上：先从伙伴取回
  const mateFlag = ld83.state(mk({
    floor: 60044,
    items: ['不可思议的贝壳', '黑色的旗'],
    ownItems: ['不可思议的贝壳'],
    compHas: (n) => (n === '黑色的旗' ? '阿飞' : ''),
  })).step;
  assert.match(mateFlag.text, /从伙伴阿飞身上取回黑色的旗/);
  assert.equal(mateFlag.where, undefined);

  // 主角持有黑色的旗：直接去 60044 找席格开战
  const ready = ld83.state(mk({
    floor: 60044,
    items: ['不可思议的贝壳', '黑色的旗'],
    ownItems: ['不可思议的贝壳', '黑色的旗'],
  })).step;
  assert.match(ready.text, /带黑色的旗找席格打一场/);
  assert.deepEqual([ready.where.floor, ready.where.x, ready.where.y], [60044, 8, 7]);

  // 60045 战后领动物园养的拉斯基
  const after = ld83.state(mk({ floor: 60045 })).step;
  assert.match(after.text, /留一个宠物空位.*动物园养的拉斯基/);
  assert.deepEqual([after.where.floor, after.where.x, after.where.y], [60045, 8, 7]);
});

test('动物园指引：波波顿饲料提示、换完 11/11 白萝卜后直接交园长、里拉拉防吞萝卜与贝壳校验', () => {
  const lei = { petId: 905, name: '雷尔胖', level: 1 };
  const bo = { petId: 786, name: '波波顿', level: 1 };
  const laski = { petId: 854, name: '动物园养的拉斯基', level: 1 };

  // 波波顿带肉食性饲料二号提示别带错饲料
  const boStep = ld82.state(baseCtx({
    end: (n) => n === 81,
    now: (n) => n === 82,
    pets: [lei],
    items: ['肉食性饲料二号'],
  })).step;
  assert.deepEqual([boStep.where.floor, boStep.where.x, boStep.where.y], [7000, 165, 173]);
  assert.match(boStep.tip, /肉食性饲料二号/);

  // 三只齐了但未换 11/11 白萝卜：提示想拿里拉拉铠先跟踪里拉拉
  const before11 = ld82.state(baseCtx({
    end: (n) => [81, 83].includes(n),
    now: (n) => n === 82,
    pets: [lei, bo, laski],
    memos: ['咬过的白萝卜 (10/11)'],
  })).step;
  assert.match(before11.text, /先跟踪「里拉拉和拉拉」/);

  // 换完 11/11 白萝卜后：直接交园长，不再循环提示去跟踪里拉拉
  const after11 = ld82.state(baseCtx({
    end: (n) => [81, 83].includes(n),
    now: (n) => n === 82,
    pets: [lei, bo, laski],
    memos: ['咬过的白萝卜 (11/11)'],
  })).step;
  assert.match(after11.text, /交给沙利斯园长/);
  assert.doesNotMatch(after11.text, /先跟踪「里拉拉和拉拉」/);

  // ld83 在 end(83) 换 11/11 前缺少贝壳时提示拿贝壳
  const noShell = ld83.state(baseCtx({
    end: (n) => [6, 81, 83].includes(n),
    now: (n) => [71, 82].includes(n),
    pets: [lei, bo, laski],
    items: [],
    ownItems: [],
    memos: ['咬过的白萝卜 (10/11)'],
  })).step;
  assert.match(noShell.text, /贝壳/);

  // ld83 在 end(83) 换 11/11 前及 end(82) 领铠前，带铲子或多余萝卜先提示存好防吞
  for (const done82 of [false, true]) {
    const conflict = ld83.state(baseCtx({
      end: (n) => (done82 ? [81, 82, 83] : [81, 83]).includes(n),
      now: (n) => [71, 82].includes(n),
      pets: [lei, bo, laski],
      items: ['不可思议的贝壳', '可以挖萝卜的铲子', '白萝卜'],
      ownItems: ['不可思议的贝壳', '可以挖萝卜的铲子', '白萝卜'],
      memos: [done82 ? '咬过的白萝卜 (11/11)' : '咬过的白萝卜 (10/11)'],
      ownMemos: [done82 ? '咬过的白萝卜 (11/11)' : '咬过的白萝卜 (10/11)'],
    })).step;
    assert.match(conflict.text, /先存好铲子和多余的红、白萝卜/);
  }
});
