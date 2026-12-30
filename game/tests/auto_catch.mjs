// node --test tests/auto_catch.mjs (Node 24). No browser or live save needed.
import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { BattleUI } = await import('../src/ui/battle.ts');
const { CompanionBrain } = await import('../src/companion/brain.ts');
const { autoCatch } = await import('../src/ui/auto_catch.ts');
const { aiMode } = await import('../src/ui/ai_mode.ts');

function status(count) {
  return { pets: Array(5).fill(null).fill({}, 0, count), player: { level: 60, charm: 50 },
    battlePet: -1, items: [], magics: [], petSkills: [] };
}
function unit(no, name, level = 60) {
  return { no, name, level, gfx: 100250, hp: 30, maxHp: 30, flags: 0 };
}

test('图鉴已亮，指定乌力继续抓，主角满栏后按顺序代抓', () => {
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.setDex(true);
  autoCatch.setCaughtCheck(() => true);
  autoCatch.addTarget('乌力', 100250);
  const owner = status(4);
  const helpers = ['甲', '乙'].map(name => ({ name, status: status(4) }));
  const catchTeam = () => ({ owner, helpers });
  const units = new Map([unit(0, '主角'), unit(1, '甲'), unit(2, '乙'), unit(10, '乌力', 3),
    unit(11, '乌力', 4), unit(12, '乌力', 5)].map(u => [u.no, u]));
  const cmds = [];
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    status: owner, units, myNo: 0, bpFlag: 0, needPet: true, catchTeam,
    onCommand: c => cmds.push(c), onCatchBlocked: msg => cmds.push(msg),
    sub: { replaceChildren() {} }, stopCountdown() {}, log() {},
  });
  const turn = () => {
    cmds.length = 0;
    ui.runAi(false);
    return [...cmds];
  };
  const partner = no => {
    const sent = [];
    const brain = new CompanionBrain({ status: helpers[no - 1].status, battleCommand: c => sent.push(c) }, () => '主角');
    Object.assign(brain, { myNo: no, units, catchTeam });
    brain.actTurn(0);
    return sent;
  };
  assert.deepEqual(turn(), ['T|A|FIX', 'W|FF|FF']);
  owner.pets[4] = {};
  units.delete(10);
  assert.deepEqual(turn(), ['G', 'W|FF|FF']);
  assert.deepEqual(partner(1), ['T|B|FIX', 'W|FF|FF']);
  assert.deepEqual(partner(2), ['H|C|FIX', 'W|FF|FF']);
  helpers[0].status.pets[4] = {};
  units.delete(11);
  assert.deepEqual(partner(2), ['T|C|FIX', 'W|FF|FF']);
  helpers[1].status.pets[4] = {};
  assert.deepEqual(turn(), ['H|C', 'W|FF|FF']);
  assert.equal(aiMode.on, true);
  assert.deepEqual(partner(1), ['H|C', 'W|FF|FF']);
  autoCatch.toggleTrain('乌力', 100250);
  assert.equal(autoCatch.wants('乌力', 100250, 3), false);
  assert.equal(autoCatch.wants('乌力', 100250, 1), true);
  autoCatch.clearTargets();
  assert.equal(autoCatch.wants('乌力', 100250, 1), false);
});

test('定向抓失败继续试，主角或伙伴成功后全队正常攻击，下一场可再抓', () => {
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.setDex(false);
  autoCatch.addTarget('乌力', 100250);
  const owner = status(4);
  const helper = status(4);
  const catchTeam = () => ({ owner, helpers: [{ name: '甲', status: helper }] });
  const units = new Map([unit(0, '主角'), unit(1, '甲'), unit(10, '乌力', 3), unit(11, '乌力', 4)]
    .map(u => [u.no, u]));
  const cmds = [];
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    status: owner, units, myNo: 0, bpFlag: 0, needPet: true, catchTeam,
    onCommand: c => cmds.push(c), stage: { play: async () => {} }, render() {}, pump() {},
    sub: { replaceChildren() {} }, stopCountdown() {}, log() {},
  });
  const brain = new CompanionBrain({ status: helper, battleCommand: c => cmds.push(c) }, () => '主角');
  Object.assign(brain, { myNo: 1, units, catchTeam });
  ui.process('BT|a0|rA|f0|');
  ui.runAi(false);
  assert.equal(cmds[0], 'T|A|FIX');
  cmds.length = 0;
  ui.process('BH|a1|rB|f0|d1|FF|BT|a0|rA|f1|');
  owner.pets[4] = {};
  brain.onBattleLine('BT|a0|rA|f1|');
  units.delete(10);
  ui.runAi(false);
  assert.equal(cmds[0], 'H|B');
  cmds.length = 0;
  brain.actTurn(0);
  assert.equal(cmds[0], 'H|B');
  const nextUnits = new Map(units);
  nextUnits.set(12, unit(12, '乌力', 5));
  brain.onEncounter(1);
  brain.units = nextUnits;
  cmds.length = 0;
  brain.actTurn(0);
  assert.equal(cmds[0], 'T|B|FIX');
  brain.onBattleLine('BT|a1|rB|f1|');
  nextUnits.delete(11);
  cmds.length = 0;
  brain.actTurn(0);
  assert.equal(cmds[0], 'H|C');
  autoCatch.clearTargets();
});

test('六只同种敌人只锁一只，伙伴分别清场，受伤的清场目标不会抢锁', () => {
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.clearTargets();
  autoCatch.addTarget('乌力', 100250);
  const owner = status(1);
  const helpers = ['甲','乙','丙','丁'].map(name => ({ name, status: status(1) }));
  const units = new Map([unit(0,'主角'),...helpers.map((h,i)=>unit(i+1,h.name)),
    ...helpers.map((h,i)=>unit(i+6,'出战宠')), ...Array.from({length:6},(_,i)=>unit(10+i,'乌力',5))].map(u=>[u.no,u]));
  units.get(12).hp = 20;
  const cmds = [];
  const brains = helpers.map((h,i) => {
    h.status.battlePet = 0;
    h.status.petSkills[0] = [{slot:0,id:1,target:1},{slot:1,id:3,name:'魔法',target:3}];
    const b = new CompanionBrain({status:h.status,battleCommand:c=>cmds.push(c)},()=> '主角');
    return Object.assign(b,{myNo:i+1,units,catchTeam:()=>({owner,helpers})});
  });
  for (const b of brains) b.actTurn(0);
  assert.deepEqual(cmds,['H|A|FIX','W|0|F|FIX','H|B|FIX','W|FF|FF','H|D|FIX','W|FF|FF','H|E|FIX','W|FF|FF']);
  units.get(10).hp = 1;
  cmds.length = 0;
  for (const b of brains) b.actTurn(0);
  assert.equal(cmds[0],'H|A|FIX');
  for (const no of [10,11,13,14,15]) units.delete(no);
  cmds.length = 0;
  for (const b of brains) b.actTurn(0);
  assert.ok(cmds.every(c=>c==='G'||c==='W|FF|FF'));
  autoCatch.clearTargets();
});

test('吉鲁岛可以指定抓任务巨大玛恩摩，不误抓同图号的其它怪', () => {
  const name = '巨大玛恩摩', gfx = 100355;
  assert.ok(autoCatch.encountersOf(300).some(e => e.name === name && e.gfx === gfx));
  autoCatch.clearTargets();
  autoCatch.setDex(true);
  assert.equal(autoCatch.wants(name, gfx, 60), false);
  autoCatch.addTarget(name, gfx);
  assert.ok(autoCatch.wants(name, gfx, 60));
  assert.equal(autoCatch.wants('其它任务怪', gfx, 60), false);
  assert.equal(autoCatch.shouldFree(name, gfx, 60), false);
  autoCatch.clearTargets();
  autoCatch.setDex(false);
});

test('同名卡比特按每只怪的禁抓标记筛选，手动、自动和代抓一致', async () => {
  const { parseBC, catchOrder, backupCatch } = await import('../src/ui/battle.ts');
  const [locked, wild] = parseBC('BC|0|A|卡比特||187C7|3C|30|40|80000020|0||0|0|0|B|卡比特||187C7|3C|30|40|0|0||0|0|0|');
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.addTarget(locked.name, locked.gfx);
  const owner = unit(0, '主角'), helper = unit(1, '伙伴');
  const units = new Map([owner, helper, locked, wild].map(u => [u.no, u]));
  const manual = u => BattleUI.prototype.canTarget.call({myNo: 0}, {cmd:'T'}, u);
  assert.equal(manual(locked), false);
  assert.equal(manual(wild), true);
  wild.level = locked.level = 1;
  assert.deepEqual(catchOrder(units, owner, locked.no), [wild]);
  const team = {owner:status(5),helpers:[{name:'伙伴',status:status(2)}]};
  assert.equal(backupCatch(units, owner, team, locked.no)?.target, wild);
});

test('低级宠和伙伴共同压血，合计限伤，睡眠、催眠回合和残血停手', async () => {
  const { catchPress } = await import('../src/ui/battle.ts');
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.clearTargets();
  autoCatch.addTarget('乌力',100250);
  const owner = status(1), helper = status(1);
  const team = {owner,helpers:[{name:'甲',status:helper}]};
  const me = unit(0,'主角'), target = {...unit(10,'乌力',3),hp:400,maxHp:400};
  const units = new Map([me,unit(1,'甲'),unit(5,'低级宠'),unit(6,'伙伴宠'),target].map(u=>[u.no,u]));
  for (const s of [owner,helper]) {
    s.battlePet = 0;
    s.petSkills[0] = [{slot:2,id:1,target:1}];
  }
  owner.player.atk = 85;
  owner.pets[0].atk = 5;
  helper.player.atk = 60;
  helper.pets[0].atk = 40;
  const cmds = [];
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    status:owner, units, myNo:0, bpFlag:0, needPet:true, catchTeam:()=>team,
    onCommand:c=>cmds.push(c), sub:{replaceChildren(){}}, stopCountdown(){}, log(){},
  });
  const brain = new CompanionBrain({status:helper,battleCommand:c=>cmds.push(c)},()=> '主角');
  Object.assign(brain,{myNo:1,units,catchTeam:()=>team});
  const turn = () => { cmds.length=0; ui.runAi(false); brain.actTurn(0); return [...cmds]; };
  assert.deepEqual(turn(),['H|A|FIX','W|2|A|FIX','H|A|FIX','W|2|A|FIX']);
  target.hp = 300;
  assert.deepEqual(turn(),['H|A|FIX','W|FF|FF','H|A|FIX','W|FF|FF']);
  target.hp = 120;
  const capture = ['T|A|FIX','W|FF|FF','G','W|FF|FF'];
  assert.deepEqual(turn(),capture);
  target.hp = 400;
  target.flags = 1<<5;
  assert.deepEqual(turn(),capture);
  target.flags = 0;
  owner.petSkills[0].push({id:110,slot:3,target:1});
  assert.deepEqual(turn(),['G','W|3|A|FIX','G','W|FF|FF']);
  owner.petSkills[0].pop();
  owner.pets.fill({},1);
  assert.deepEqual(turn(),['H|A|FIX','W|2|A|FIX','T|A|FIX','W|2|A|FIX']);
  owner.pets.fill(null,1);
  helper.items[2] = {type:4};
  units.get(6).hp = 0;
  owner.player.atk = 200;
  assert.deepEqual([...catchPress(units,me,team,target)],[5]);
  aiMode.set(false);
  assert.equal(catchPress(units,me,team,target).size,0);
  autoCatch.clearTargets();
});

const { CatchHistory, planCatch, parseBC } = await import('../src/ui/battle.ts');

const defaultTurn = autoCatch.getTrans;
test.afterEach(() => { autoCatch.getTrans = defaultTurn; });

function encounter(rate, kind = 'dex') {
  autoCatch.getTrans = () => 1;
  aiMode.set(true);
  autoCatch.set(true);
  autoCatch.clearTargets();
  autoCatch.setCaughtCheck(() => false);
  autoCatch.setDex(true);
  const owner = status(1);
  const me = unit(0, '主角', 92);
  const target = { ...unit(17, '卡伊霍恩', kind === 'train' ? 1 : 96),
    gfx: 100377, hp: 224, maxHp: 673, catchRates: [rate] };
  if (kind !== 'dex') {
    autoCatch.addTarget(target.name, target.gfx);
    if (autoCatch.isTrain(target.name, target.gfx) !== (kind === 'train'))
      autoCatch.toggleTrain(target.name, target.gfx);
  }
  const units = new Map([[0, me], [17, target]]);
  const team = { owner, helpers: [] };
  const history = new CatchHistory();
  const plan = () => planCatch(units, me, team, history);
  return { owner, me, target, units, team, history, plan };
}

test('0160 预判按站位读取，卡伊霍恩 224/673 无安全出手时全队恢复攻击', () => {
  const { me, target, owner, team, units } = encounter(0);
  const line = 'BC|0|11|卡伊霍恩||18819|60|E0|2A1|0|0||0|0|0|';
  assert.equal(parseBC(line)[0].catchRates, undefined);
  const decoded = parseBC(line+'|C170004059998|');
  assert.equal(decoded.length, 1);
  assert.deepEqual(decoded[0].catchRates, [0,4,5,99,98]);
  owner.player.atk = 120;
  const cmds = [];
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    status: owner, units, myNo: 0, bpFlag: 0, needPet: true, catchTeam: () => team,
    onCommand: c => cmds.push(c), sub: { replaceChildren() {} }, stopCountdown() {}, log() {},
  });
  const helper = status(1);
  units.set(1,unit(1,'甲'));
  team.helpers.push({name:'甲',status:helper});
  const brain = new CompanionBrain({status:helper,battleCommand:c=>cmds.push(c)},()=>me.name);
  Object.assign(brain,{myNo:1,units,catchTeam:()=>team});
  ui.runAi(false);
  brain.actTurn(0);
  assert.deepEqual(cmds,['H|11','W|FF|FF','H|11','W|FF|FF']);
  assert.ok(ui.catches.skipped.has(target.no));
});

test('低于 5% 先催眠，压血可低于 30%，无进展时停止，5% 允许抓', () => {
  const { plan, units, owner, target } = encounter(4);
  owner.battlePet = 0;
  owner.petSkills[0] = [{id:733,slot:1,target:3}];
  units.set(5,unit(5,'宠物'));
  assert.equal(plan().sleep.id,733);
  assert.equal(plan().sleep.id,733);
  target.hp = 100;
  owner.player.atk = 30;
  for (let i=0;i<4;i++) assert.deepEqual([...plan().press],[0]);
  assert.equal(plan(),undefined);
  target.catchRates[0] = 12;
  assert.equal(plan(),undefined);
  assert.ok(encounter(5).plan());
  assert.equal(encounter(99).plan(),undefined);
});

test('按实际失败的 BT 计数，图鉴 10 次、任务 30 次，主角和伙伴共用，换目标和换战斗重置', () => {
  for (const [kind,limit] of [['dex',10],['quest',30]]) {
    const { plan, units, history, target, team, me } = encounter(kind === 'dex' ? 5 : 1,kind);
    for (let n=0;n<limit;n++) {
      assert.equal(plan().target.no,17);
      history.record('BH|a0|r11|f0|BT|a'+(n%2)+'|r11|f0|',units,0);
    }
    assert.equal(plan(),undefined);
    assert.ok(planCatch(units,me,team,new CatchHistory()));
    units.set(18,{...target,no:18});
    assert.equal(plan().target.no,18);
  }
});

test('培养宠不会被压血，零概率或连续失败转手动。代抓按伙伴概率判定', () => {
  const { owner, team, units, target, history, plan } = encounter(0,'train');
  owner.player.atk = 1;
  assert.match(plan().blocked,/保护/);
  owner.pets.fill({});
  units.set(1,unit(1,'甲',92));
  team.helpers.push({name:'甲',status:status(1)});
  target.catchRates[1] = 7;
  assert.equal(plan(),undefined,'满栏时不代抓培养宠');
  autoCatch.toggleTrain(target.name,target.gfx);
  assert.equal(plan().helper.no,1);
  assert.equal(plan().press.size,1,"普通指定宠仍可压血");
  owner.pets[4]=null;
  autoCatch.toggleTrain(target.name,target.gfx);
  history.failures.set(17,30);
  assert.match(plan().blocked,/保护/);
});

test('伊甸园选宠包含饲料怪，波波顿默认不限等级并保留手动选择', async () => {
  const { catchOrder } = await import('../src/ui/battle.ts');
  const list = autoCatch.encountersOf(7000);
  assert.equal(list.filter(e => e.name === '雷尔胖').length, 1);
  const pet = list.find(e => e.name === '波波顿');
  assert.deepEqual(pet, { name: '波波顿', gfx: 100881, lvMin: 1, lvMax: 70 });
  autoCatch.clearTargets();
  autoCatch.toggleTarget(pet.name, pet.gfx, 7000);
  const owner = unit(0, '主角', 90);
  const units = new Map([1, 2, 70].map((level, i) => [10 + i, { ...unit(10 + i, pet.name, level), gfx: pet.gfx }]));
  assert.equal(catchOrder(units, owner).length, 3);
  autoCatch.toggleTrain(pet.name, pet.gfx);
  autoCatch.addTarget(pet.name, pet.gfx, 7000);
  assert.deepEqual(catchOrder(units, owner).map(u => u.level), [1]);
  autoCatch.toggleTarget(pet.name, pet.gfx, 7000);
  assert.equal(autoCatch.hasTarget(pet.name, pet.gfx), false);
});

test('点亮图鉴只放本场新抓的高等级非任务宠，特殊地图不豁免，已点亮不追抓 1 级', () => {
  autoCatch.clearTargets();
  autoCatch.setDex(true);
  autoCatch.resetTries();
  autoCatch.setCaughtCheck(() => false);
  for (const [name, gfx, lv] of [['蓝宝', 100864, 93], ['比特', 100858, 82], ['麦丁布斯', 100875, 98]]) {
    assert.equal(autoCatch.shouldFree(name, gfx, lv), false);
    autoCatch.noteTry(name, gfx, lv);
    assert.equal(autoCatch.shouldFree(name, gfx, lv), true);
    assert.equal(autoCatch.shouldFree(name, gfx, lv - 1), false);
    autoCatch.resetTries();
    assert.equal(autoCatch.shouldFree(name, gfx, lv), false);
  }
  autoCatch.noteTry('雷尔胖', 100825, 80);
  assert.equal(autoCatch.shouldFree('雷尔胖', 100825, 80), false);
  autoCatch.noteTry('蓝宝', 100864, 1);
  assert.equal(autoCatch.shouldFree('蓝宝', 100864, 1), false);
  autoCatch.setCaughtCheck(() => true);
  assert.equal(autoCatch.wants('蓝宝', 100864, 1), false);
  autoCatch.setCaughtCheck(() => false);
  autoCatch.noteTry('蓝宝', 100864, 93);
  autoCatch.addTarget('蓝宝', 100864);
  assert.equal(autoCatch.shouldFree('蓝宝', 100864, 93), false);
  autoCatch.resetTries();
  autoCatch.clearTargets();
  autoCatch.setDex(false);
});

test('三维分转后，定向抓和点亮图鉴都服从新门槛', async () => {
  const { POKEDEX_PETS } = await import('../src/ui/auto_catch.ts');
  const old = autoCatch.getTrans;
  autoCatch.setCaughtCheck(() => false);
  autoCatch.setDex(true);
  try {
    for (const [id, turn] of [[742,0],[969,0],[313,1],[35,5],[37,5],[38,6],[117,6],[120,6],[122,1],[766,2],[1117,2],[1065,2],[1052,3],[1055,3],[1096,3],[134,4]]) {
      const {name,gfx} = POKEDEX_PETS.find(p => p.no === id);
      for (let t = 0; t <= 6; t++) {
        autoCatch.getTrans = () => t;
        autoCatch.clearTargets();
        assert.equal(autoCatch.wants(name,gfx,1), t >= turn, name);
        autoCatch.addTarget(name,gfx);
        assert.equal(autoCatch.wants(name,gfx,1), t >= turn, name);
      }
    }
  } finally {
    autoCatch.clearTargets();
    autoCatch.setDex(false);
    autoCatch.getTrans = old;
  }
});

test('落马标志按有符号数读取，回放骑宠只用于显示，不覆盖结算', async () => {
  const { battleMount } = await import('../src/ui/battle.ts');
  const s = {player:{ridePetNo:-1},pets:[null,{name:'贝鲁卡',level:76,maxHp:716,hp:1}]};
  const unit = flag => parseBC('BC|0|0|队长||187C7|82|30|40|0|'+flag+'|贝鲁卡|4C|265|2CC|')[0];
  assert.deepEqual(battleMount(s,unit('1')),{slot:1,hp:613});
  assert.equal(s.player.ridePetNo,-1);
  assert.equal(s.pets[1].hp,1);
  for (const flag of ['FFFFFFFF','FFFFFFFE','FFFFFFFD']) {
    assert.ok(unit(flag).ride < 0);
    assert.equal(battleMount(s,unit(flag)).slot,-1);
  }
});

test('满场一级宠，主角或伙伴成功一次后全队停抓，下一场重置', () => {
  for (const kind of ['train', 'quest', 'dex']) {
    for (const actor of [0, 1]) {
      const { units, me, team, history, plan, target } = encounter(80, kind);
      for (let no = 10; no < 20; no++) units.set(no, { ...target, no, level: 1 });
      team.helpers.push({ name: '甲', status: status(0) });
      assert.ok(plan());
      history.record('BT|a' + actor + '|rA|f0|', units, 0);
      assert.ok(plan());
      history.record('BT|a' + actor + '|rA|f1|', units, 0);
      assert.equal(plan(), undefined);
      units.delete(10);
      assert.equal(plan(), undefined);
      assert.ok(planCatch(units, me, team, new CatchHistory()));
    }
  }
  autoCatch.clearTargets();
});

test('任务解锁补抓点宠物纳入选要抓的清单，普通号未解锁与已解锁均检查任务与转生条件', () => {
  const oldTrans = autoCatch.getTrans;
  const oldHabitats = autoCatch.getHabitats;
  try {
    autoCatch.clearTargets();
    autoCatch.setDex(false);

    // 1. 普通号未解锁（即使 6 转）：补抓点不进清单
    autoCatch.getTrans = () => 6;
    autoCatch.getHabitats = () => 0;
    assert.equal(autoCatch.encountersOf(31705).some(e => e.name === '扬奇洛斯'), false);
    assert.equal(autoCatch.encountersOf(300).some(e => e.name === '伦迪' || e.name === '固力摩'), false);
    assert.equal(autoCatch.encountersOf(30015).some(e => e.name === '胖达利'), false);

    // 2. 0 转提前解锁任务：0 转补抓点（五兄弟人龙 bit 8）纳入，1/2 转补抓点因转生不够不纳入且不可抓
    autoCatch.getTrans = () => 0;
    autoCatch.getHabitats = () => (1 << 8) | (1 << 1) | (1 << 5);
    const dragons = autoCatch.encountersOf(31705);
    for (const name of ['利则诺顿', '扬奇洛斯', '邦浦洛斯', '邦奇诺', '布鲁顿']) {
      const entry = dragons.find(e => e.name === name);
      assert.ok(entry, name);
      assert.equal(entry.lvMin, 1);
      assert.equal(entry.lvMax, 1);
    }
    assert.equal(autoCatch.encountersOf(300).some(e => e.name === '伦迪' || e.name === '固力摩'), false);
    assert.equal(autoCatch.encountersOf(30015).some(e => e.name === '胖达利'), false);
    autoCatch.addTarget('伦迪', 101761);
    assert.equal(autoCatch.wants('伦迪', 101761, 1), false);

    // 3. 1 转 + bit 1：伦迪、固力摩纳入 300 清单，未解锁的普鲁夏（bit 2）不纳入；且伦迪可抓 1 级
    autoCatch.getTrans = () => 1;
    autoCatch.getHabitats = () => 1 << 1;
    const f300 = autoCatch.encountersOf(300);
    assert.deepEqual(f300.find(e => e.name === '伦迪'), { name: '伦迪', gfx: 101761, lvMin: 1, lvMax: 1 });
    assert.deepEqual(f300.find(e => e.name === '固力摩'), { name: '固力摩', gfx: 100894, lvMin: 1, lvMax: 1 });
    assert.equal(f300.some(e => e.name === '普鲁夏'), false);
    assert.equal(autoCatch.wants('伦迪', 101761, 1), true);
    assert.equal(autoCatch.wants('伦迪', 101761, 2), false);

    // 4. 2 转 + bit 5：30015 仅纳入已解锁的胖达利，不含未解锁的胖达多（bit 6）和克利多斯（bit 7）
    autoCatch.getTrans = () => 2;
    autoCatch.getHabitats = () => 1 << 5;
    const f30015 = autoCatch.encountersOf(30015);
    assert.deepEqual(f30015.find(e => e.name === '胖达利'), { name: '胖达利', gfx: 101719, lvMin: 1, lvMax: 1 });
    assert.equal(f30015.some(e => e.name === '胖达多' || e.name === '克利多斯'), false);
    autoCatch.addTarget('胖达利', 101719);
    assert.equal(autoCatch.wants('胖达利', 101719, 1), true);
  } finally {
    autoCatch.clearTargets();
    autoCatch.setDex(false);
    autoCatch.getTrans = oldTrans;
    autoCatch.getHabitats = oldHabitats;
  }
});

test('点亮图鉴时取消定向目标，当次不再捕捉，重新勾选可恢复',()=>{
  autoCatch.clearTargets(); autoCatch.setCaughtCheck(()=>false);
  autoCatch.setDex(true); autoCatch.addTarget('乌力',100250);
  autoCatch.toggleTarget('乌力',100250);
  assert.equal(autoCatch.wants('乌力',100250,1),false);
  autoCatch.addTarget('乌力',100250);
  assert.equal(autoCatch.wants('乌力',100250,1),true);
  autoCatch.setDex(false); autoCatch.clearTargets();
});
test('手动捕捉分别检查主角及当前伙伴，满栏时不能沿用捕捉指令',()=>{
  const p={cmd:'T'}, ui=Object.assign(Object.create(BattleUI.prototype),{myNo:0,status:status(5),lastPlayerPick:p});
  assert.equal(ui.carryPlayerPick().cmd,'H');
  assert.equal(ui.canTarget(p,unit(10,'乌力')),false);
  ui.partner={status:status(4),no:1};
  assert.equal(ui.canTarget(p,unit(10,'乌力')),true);
});

test('三转乌力王和六转十三精灵印分别解锁培养筛选', async () => {
  const {filterLimit}=await import('../src/ui/auto_catch.ts');
  const bits = [];
  assert.equal(filterLimit(6,bits),0);
  bits[5]=1<<28;
  assert.equal(filterLimit(6,bits),0);
  bits[5]|=1<<10;
  assert.deepEqual([0,1,2,3,4,5,6].map(t=>filterLimit(t,bits)),[0,0,0,1,1,1,2]);
});
test('自动培养只释放本场主角新抓的低品级宠，625 组资质逐一对照宠物窗', async t => {
  const {petGrowth,loadPetBase}=await import('../src/ui/petgrowth.ts');
  const data=(await import('../src/data/encounter.json',{with:{type:'json'}})).default;
  t.mock.method(globalThis,'fetch',async()=>({json:async()=>data}));
  await loadPetBase();
  const {owner,target,units}=encounter(50,'train');
  let choice=0;
  const old=globalThis.localStorage;
  const trans=autoCatch.getTrans;
  t.after(()=>{autoCatch.progress=[];autoCatch.getTrans=trans;globalThis.localStorage=old;});
  globalThis.localStorage={getItem:()=>String(choice)};
  autoCatch.progress=Array(7).fill(0x3fffffff);
  autoCatch.getTrans=()=>6;
  owner.petGear=[];
  const b=data.pets.find(p=>p.name===target.name&&p.gfx===target.gfx);
  const pet={...target,petId:b.no,petRank:b.rank,level:1,transmigration:0,allocPoint:0};
  const run=(line='BT|a0|r11|f1|',change=()=>{})=>{
    owner.pets=[{...pet},null,null,null,null];
    const h=new CatchHistory();
    h.attempt(target,owner);
    h.record(line,units,0);
    owner.pets[1]={...pet};
    change(h);
    const result=h.release(owner);
    assert.equal(h.release(owner),undefined);
    return result;
  };
  const grades=new Set();
  for(let i=624;i>=0;i--){
    pet.allocPoint=b.base.reduce((n,x,j)=>n*256+x+Math.floor(i/5**j)%5-2,0);
    const grade=petGrowth(pet).grade.name;
    grades.add(grade);
    for(choice=0;choice<=3;choice++){
      const drop=choice<=2 && ['孱弱','普通'].slice(0,choice).includes(grade);
      assert.equal(run()?.slot,drop?1:undefined);
    }
  }
  assert.ok(grades.has('稀有')&&grades.has('完美')&&grades.has('孱弱'));
  choice=2;
  assert.equal(run()?.slot,1);
  for(const line of ['','BT|a0|r11|f0|','BT|a1|r11|f1|','BT|a0|r10|f1|'])assert.equal(run(line),undefined);
  for(const change of [()=>owner.pets[1].allocPoint=undefined,()=>owner.pets[1].level=2,
    ()=>owner.pets[1].name='其他宠物',()=>owner.pets[2]={...pet},()=>owner.pets[0]=null,
    ()=>owner.pets[1].freeName='保留',()=>choice=0]){
    assert.equal(run(undefined,change),undefined);
  }
  choice=2;
  autoCatch.toggleTrain(target.name,target.gfx);
  assert.equal(run(),undefined);
});
