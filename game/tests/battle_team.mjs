import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location = { port: '5280' };
globalThis.window = { setInterval: () => 1 };
globalThis.localStorage = { getItem: () => null };
const { BattleUI, parseBC } = await import('../src/ui/battle.ts');
const { CompanionBrain } = await import('../src/companion/brain.ts');
const { aiMode } = await import('../src/ui/ai_mode.ts');

function team(count = 5) {
  const bc = 'BC|0|' + Array.from({length: 11}, (_, i) =>
    i.toString(16) + '|角色' + i + '||1|5A|100|100|0|0||0|0|0|').join('');
  const sent = Array.from({length: count}, () => []);
  const status = i => ({player: {name:'角色'+i}, battlePet: i, petSkills: [], pets: [], items: [], magics: []});
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    partnerPicks:new WeakMap(), active:true, turn:-1, phase:'none', myNo:0, mp:20, bpFlag:0, status:status(0),
    units:new Map(parseBC(bc).map(u => [u.no,u])), cnt:{}, sub:{replaceChildren(){}},
    render(){}, log(){}, tick(){}, onCommand: cmd => sent[0].push(cmd),
  });
  const brains = sent.slice(1).map((out, i) => {
    const brain = new CompanionBrain({status:status(i+1), battleCommand:cmd => out.push(cmd)}, () => '角色0');
    brain.manualEnabled = () => true;
    brain.onManualReady = () => ui.partnerReady();
    brain.onEncounter(6);
    brain.onBattleLine('BP|'+(i+1)+'|0|15');
    brain.onBattleLine(bc);
    return brain;
  });
  ui.takePartner = turn => {
    for (const b of brains) { const next = b.takeManual(turn); if (next) return next; }
  };
  return {ui, brains, sent, bc};
}

test('五人五宠共用两分钟，伙伴先到，重复 BA 不重复出招', () => {
  const {ui, brains, sent} = team();
  for (const b of brains) { b.onBattleLine('BA|0|0'); b.onBattleLine('BA|0|0'); }
  const now = Date.now();
  ui.process('BA|0|0');
  const deadline = ui.cntEnd;
  assert.ok(deadline >= now+120000 && deadline <= Date.now()+120000);
  for (let i=0; i<5; i++) {
    assert.equal(ui.actorNo, i);
    assert.equal(ui.s.battlePet, i);
    assert.equal(ui.actorMp, i ? 21 : 20);
    assert.equal(ui.phase,'player');
    ui.debugClickUnit(10);
    assert.equal(ui.phase,'pet');
    ui.commit('W|'+i+'|A');
    assert.equal(ui.cntEnd, deadline);
    assert.deepEqual(sent[i], ['H|A','W|'+i+'|A']);
  }
  assert.equal(ui.phase,'none');
  assert.equal(ui.actorNo,0);
});

test('伙伴晚到、超时只补未选的人宠', () => {
  const {ui, brains, sent} = team(4);
  ui.process('BA|0|0');
  ui.commit('G'); ui.commit('W|0|A');
  brains[0].onBattleLine('BA|0|0');
  ui.commit('G');
  brains[1].onBattleLine('BA|0|0');
  ui.timeUp();
  brains[2].onBattleLine('BA|0|0');
  assert.deepEqual(sent,[['G','W|0|A'],['G','W|FF|FF'],['N','W|FF|FF'],['N','W|FF|FF']]);
});

test('中途切自动不重复发人物指令，缺席的宠物待机', () => {
  const {ui, brains, sent} = team(2);
  ui.units.delete(5);
  ui.process('BA|0|0');
  brains[0].onBattleLine('BA|0|0');
  ui.commit('G'); ui.commit('G');
  aiMode.set(true);
  try { ui.switchToAuto(); } finally { aiMode.set(false); }
  assert.deepEqual(sent[0],['G','W|FF|FF']);
  assert.equal(sent[1].length,2);
  assert.match(sent[1][1],/^W\|/);
  assert.equal(ui.phase,'none');
});

test('主角无宠时刷新战场，伙伴仍能给自己的宠物下令', () => {
  const {ui, brains, bc} = team(2);
  Object.assign(ui, { unitEls:new Map(), onSeen(){}, checkEnd(){} });
  ui.units.delete(5);
  ui.process('BA|0|0');
  brains[0].onBattleLine('BA|0|0');
  ui.commit('G');
  ui.process(bc.replace('5|角色5||1|5A|100|100|0|0||0|0|0|',''));
  assert.equal(ui.status.battlePet, -1);
  assert.equal(ui.s.battlePet, 1);
  ui.commit('G');
  assert.equal(ui.phase, 'pet');
});

test('后台无画面刷新时仍推进战斗，切回时不重复推进', () => {
  let ticks = 0;
  const battle = Object.create(BattleUI.prototype);
  const now = performance.now();
  Object.assign(battle, {
    stage: { tick: () => ticks++, tickText() {} }, lastTick: now - 1000, lastTextTick: now - 1000,
    nixTick() {}, draw() { assert.fail('后台不绘制'); },
  });
  battle.active = true;
  battle.backgroundStep();
  assert.ok(ticks > 30 && ticks <= 250);
  const prior = ticks;
  battle.advanceStage(false);
  assert.ok(ticks - prior < 5);
});

test('未觉醒自动出招，觉醒任意一名后手动只接管两人两宠', () => {
  for (const awake of [-1,2]) {
    const {ui,brains,sent}=team();
    brains.forEach((brain,i)=>{
      brain.manualEnabled=()=>i===awake;
      brain.onBattleLine('BA|0|0');
      brain.onBattleLine('BA|0|0');
      assert.equal(sent[i+1].length,i===awake?0:2);
    });
    ui.process('BA|0|0');
    for(const i of awake<0?[0]:[0,awake+1]) {
      assert.equal(ui.actorNo,i);
      ui.debugClickUnit(10);
      assert.equal(ui.phase,'pet');
      ui.commit('W|'+i+'|A');
    }
    assert.equal(ui.phase,'none');
    assert.deepEqual(sent.map(s=>s.length),[2,2,2,2,2]);
  }
});

test('伙伴选招期间主角的宠物离场，只取消主角出战标记', () => {
  const {ui, bc} = team(2);
  const other = {battlePet: 2, pets: []};
  Object.assign(ui, {partner: {no: 1, status: other}, unitEls: new Map(), onSeen(){}, checkEnd(){}});
  ui.process(bc.replace(/5\|角色5\|.*?(?=6\|角色6)/,''));
  assert.equal(other.battlePet, 2);
  assert.equal(ui.status.battlePet, -1);
});
