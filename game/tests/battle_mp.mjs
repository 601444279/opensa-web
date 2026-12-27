import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
globalThis.localStorage = { getItem: () => null };
const { BattleUI } = await import('../src/ui/battle.ts');
const { CompanionBrain } = await import('../src/companion/brain.ts');

test('精灵演出按施法者更新余额，零气不再借用进战前的满气', () => {
  const ally = { no: 1, name: '伙伴', hp: 100, maxHp: 100 };
  const me = { ...ally, no: 0, name: '队长' };
  const meter = f => ({
    hp: { dataset: { f }, children: ['hpl', 'mpt', 'mpl'].map(className => ({ className, style: {} })) },
    rhp: {}, actor: { life: 100, maxLife: 100 },
  });
  const own = meter('26019'), other = meter('26014');
  const ui = Object.assign(Object.create(BattleUI.prototype), {
    units: new Map([[0, me], [1, ally]]), addEntry() {}, nix: new Set(),
    unitEls: new Map([[0, own], [1, other]]), mpOf: () => ({ mp: 100, maxMp: 100 }),
    status: { player: { mp: 100, maxMp: 100 }, magics: [{ slot: 1, mp: 20 }] },
    lastPlayerPick: { kind: 'magic', arg: 1 },
  });
  ui.process('BP|0|0|14');
  assert.equal(ui.carryPlayerPick().kind, 'magic');
  ui.movie('BJ|a1|n:滋润的精灵|mE|e1|e2|r0|FF|');
  assert.equal(ally.castMp, 14);
  assert.match(other.hp.children[2].style.width, /\* 5\)/);
  assert.equal(ui.mp, 20);
  ui.movie('BJ|a0|iBC614E|n:火|m0|FF|12345678|');
  assert.equal(ui.mp, 0);
  assert.match(own.hp.children[2].style.width, /\* 0\)/);
  assert.equal(ui.carryPlayerPick().cmd, 'H');
  ui.process('BP|0|0|23');
  ui.movie('BJ|a0|mA|e1|e2|r1|FF|');
  assert.equal(ui.mp, 10);
});

test('两名伙伴按各自回合气力复活，气不足不占目标，够气只救一次', () => {
  const helper = (no, slot, cost) => {
    const commands = [];
    const magic = { slot, mp: cost, field: 1, target: 1, memo: '气绝状态回复 100 (单人)' };
    const status = { player: { mp: 100 }, magics: [magic], items: [], battlePet: -1 };
    const brain = new CompanionBrain({ status, battleCommand: c => commands.push(c) }, () => '队长');
    brain.onEncounter(1);
    return (turn, mp) => {
      commands.length = 0;
      brain.onBattleLine(`BP|${no}|0|${mp.toString(16).toUpperCase()}`);
      brain.onBattleLine('BC|0|0|队长||1|5A|0|100|2|0||0|0|0|1|甲||1|5A|100|100|0|0||0|0|0|2|乙||1|5A|100|100|0|0||0|0|0|A|敌||1|55|100|100|0|0||0|0|0|');
      brain.onBattleLine(`BA|0|${turn}`);
      assert.equal(brain.battleMp, mp);
      return commands[0];
    };
  };
  const coat = helper(1, 1, 20), flute = helper(2, 4, 35);
  assert.deepEqual([coat(1, 0), flute(1, 14)], ['H|A', 'H|A']);
  assert.deepEqual([coat(2, 0), flute(2, 35)], ['H|A', 'J|4|0']);
  assert.deepEqual([coat(3, 20), flute(3, 35)], ['J|1|0', 'H|A']);
});

test('伙伴从本人的职业技能格出招，低气回退，宠物照常交指令', async () => {
  const { battleKind } = await import('../src/ui/battle_support.ts');
  battleKind.fromOwner(6);
  const cmds=[];
  const status={player:{atk:120},magics:[],items:[],battlePet:-1,proSkills:[null,{slot:1,id:22,use:1,mp:7}]};
  const brain=new CompanionBrain({status,battleCommand:c=>cmds.push(c)},()=> '队长');
  brain.onEncounter(6);
  for(const turn of [1,2]){
    brain.onBattleLine('BP|1|0|'+(turn===1?'7':'0'));
    brain.onBattleLine('BC|0|0|队长||1|5A|100|100|0|0||0|0|0|1|甲||1|5A|100|100|0|0||0|0|0|A|敌||1|55|300|300|0|0||0|0|0|');
    brain.onBattleLine('BA|0|'+turn);
  }
  assert.deepEqual(cmds,['P|1|A','W|FF|FF','H|A','W|FF|FF']);
});

test('伙伴野战按本人的勾选出招，关掉练习保留勾选，主角和另一人独立', async t => {
  const { trainingFor, saveTraining } = await import('../src/ui/training_store.ts');
  const { battleKind } = await import('../src/ui/battle_support.ts');
  const saved = new Map();
  t.mock.method(Math, 'random', () => 0);
  const old = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = old; });
  globalThis.localStorage = {getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
  const status={player:{name:'甲',atk:120},prof:{cls:2},magics:[],items:[],battlePet:-1,
    proSkills:[null,{slot:1,id:6,level:10.12,use:1,mp:10},{slot:2,id:1,level:10,use:1,mp:10}]};
  const cmds=[];
  const brain=new CompanionBrain({status,battleCommand:c=>cmds.push(c)},()=> '队长');
  battleKind.fromOwner(1);
  brain.onEncounter(1);
  for(const name of ['队长','乙']) saveTraining({...status,player:{name}}, {enabled:true,ids:[1]});
  for(const turn of [1,2]){
    assert.ok(saveTraining(status,{enabled:turn===1,ids:[6]}));
    brain.onBattleLine('BP|1|0|64');
    brain.onBattleLine('BC|0|0|队长||1|5A|100|100|0|0||0|0|0|1|甲||1|5A|100|100|0|0||0|0|0|A|敌||1|55|30|30|0|0||0|0|0|');
    brain.onBattleLine('BA|0|'+turn);
  }
  assert.deepEqual(cmds,['P|1|A','W|FF|FF','H|A','W|FF|FF']);
  assert.deepEqual(trainingFor(status),{enabled:false,ids:[6]});
  assert.deepEqual(trainingFor({...status,player:{name:'乙'}}),{enabled:true,ids:[1]});
});

test('隔离服实战回放逐次显示职业技能、精灵与效果，旧服名字仍可读',async()=>{
  const {Stage}=await import('../src/ui/battle_movie.ts');
  const events=[];
  const ui=Object.assign(Object.create(BattleUI.prototype),{
    units:new Map([[0,{name:'队长'}],[15,{name:'凯比特'}]]),myNo:0,unitEls:new Map(),
    addEntry:e=>events.push(e.text),
  });
  const stage=new Stage({sound(){},other:(tag,parts)=>ui.movie([tag,...parts].join('|')),loadSpr:async()=>null});
  const line='Bz|a0|p:嗜血成性|B$|a0|i57264E|m32|18D41|18D3C|FFFFFFFF|s0|t0|l0|0|64|FFF8|FFCD|0|0|o0|o1|o0|s0|0|0|1|0|r0|FF|0|0|6|0|5711438|BD|r0|1|1|m2|'+
    'Bz|a0|m:镜子的精灵 Lv1|BJ|a0|m20|e188F8|e18902|r0|FF|'+
    'Bz|a0|p:火山泉|B$|a0|i57264E|m16|18D41|18D38|FFFFFFFF|s0|t0|l0|0|FFFFFFCE|FFF8|FFCD|0|0|o0|o1|o0|s0|0|0|1|0|rF|FF|F|F|6B|0|5711438|';
  stage.play(line);
  for(let i=0;stage.playing && i<500;i++) stage.tick();
  assert.equal(stage.playing,false);
  assert.deepEqual(events,['队长 释放职业技能 嗜血成性','队长 耐久力 -6','队长 气力 +2','队长 释放精灵 镜子的精灵 Lv1','队长 释放职业技能 火山泉','队长 造成伤害　凯比特 107']);
  assert.equal(ui.mp,22);
  ui.movie('Bz|aF|s:五段攻击|');
  assert.equal(events.at(-1),'凯比特 释放技能 五段攻击');
  ui.movie('BJ|a0|n:滋润的精灵 Lv2|m4|e1|e2|r0|FF|');
  assert.equal(events.at(-1),'队长 释放精灵 滋润的精灵 Lv2');
});

test('按出手顺序显示道具、战宠技能与同拍动作，回复不漏骑宠和气力',async()=>{
  const {Stage}=await import('../src/ui/battle_movie.ts');
  const events=[];
  const ui=Object.assign(Object.create(BattleUI.prototype),{
    units:new Map([[0,{name:'队长'}],[1,{name:'伙伴'}],[5,{name:'战宠'}],[15,{name:'敌人'}]]),
    myNo:0,unitEls:new Map(),nix:new Map(),render(){},addEntry:e=>events.push(e),
  });
  const stage=new Stage({sound(){},nix:no=>ui.startNix(no),other:(tag,parts)=>ui.movie([tag,...parts].join('|')),loadSpr:async()=>null});
  stage.spr=()=>({actions:{0:Object.fromEntries(Array.from({length:8},(_,i)=>[i,{time:96,frames:[{bmp:1},{bmp:2}]}]))}});
  stage.abortMovie=reason=>assert.fail(String(reason));
  stage.play('Bz|a0|i:0:耐久力回复药|BJ|a0|m64|e18904|e188F9|r0|FF|BD|r0|0|1|d68|p0|bn|5|'+
    'Bz|a1|i:5:大块肉|BJ|a1|m26|e18904|e188FA|r5|FF|BD|r5|0|1|d7F|p0|'+
    'bg|1|bt|f|BX|5|Bc|a0|12|0|Ba|0|18D9D|Ba|0|1|BD|r0|0|2|A|p4|m2|Bz|a5|s:连续攻击|');
  for(let i=0;stage.playing && i<500;i++) stage.tick();
  assert.equal(stage.playing,false);
  assert.deepEqual(events.map(e=>e.text),['队长 对自己使用 耐久力回复药','队长 耐久力 +104','战宠 未行动',
    '伙伴 对战宠使用 大块肉','战宠 耐久力 +127','伙伴 防御','敌人 蓄力','战宠 不听指挥','队长 骑上了宠物',
    '结界展开了','结界解除了','队长 耐久力 +10，骑宠耐久力 +4，气力 +2','战宠 释放技能 连续攻击']);
  assert.equal(events[0].spell,'耐久力回复药');
  assert.equal(events[5].instant,true);
  ui.logAttacks('BH|aF|r0|f202|d3|p0|g5|r0|f2|d5|p0|g5|FF|');
  assert.equal(events.at(-3).text,'战宠 护卫 队长');
  assert.equal(events.at(-2).tgt,'战宠');
  assert.equal(events.at(-1).tgt,'队长');
});

test('气力变化当回合刷新，支持宠物段缺省和上限',()=>{
  const ui=Object.assign(Object.create(BattleUI.prototype),{myNo:0,mp:5,units:new Map([[0,{name:'甲',no:0}]]),unitEls:new Map(),status:{player:{maxMp:50}},addEntry(){}});
  ui.movie('BD|r0|1|1|A|p0|');
  assert.equal(ui.mp,15);
  ui.movie('BD|r0|0|2|0|p0|m4|');
  assert.equal(ui.mp,19);
  ui.movie('BD|r0|0|2|0|m3|');
  assert.equal(ui.mp,22);
  ui.movie('BD|r0|1|1|BE|p0|');
  assert.equal(ui.mp,50);
});
