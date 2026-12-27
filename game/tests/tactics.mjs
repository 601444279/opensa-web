import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port:'5280' };
globalThis.window = {};
const data = new Map();
globalThis.localStorage = { getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v) };
const { BattleUI, battlePos } = await import('../src/ui/battle.ts');
const { CompanionBrain } = await import('../src/companion/brain.ts');
const { selectRole, dexKey } = await import('../src/store.ts');
const { loadBook, saveBook, rule, actions, presets } = await import('../src/ui/tactics_book.ts');
const { tacticCommand, sources } = await import('../src/ui/tactics.ts');
const { F, beginSupportTurn, battleKind } = await import('../src/ui/battle_support.ts');
const { petCommand } = await import('../src/ui/pet_ai.ts');
const unit = (no,hp=100,name='甲')=>({no,hp,maxHp:100,flags:0,name});
const spell = (slot,name,memo,target=1)=>({slot,name,memo,target,field:1,mp:5});
const normal = {id:1,slot:0,target:6,field:1};
const skills = [normal,{id:10,slot:3,target:6,field:1},{id:523,slot:2,target:1,field:1}];
const status = name=>({ player:{name,maxMp:100}, battlePet:0,pets:[{}],petSkills:[skills],items:[],proSkills:[],
  magics:[spell(0,'镜子的精灵','反射'),spell(1,'滋润的精灵','耐久力回复100'),spell(2,'恩惠','耐久力回复70',2),spell(3,'复活','气绝回复')] });
function configure(name,rows,pet=false) {
  selectRole('test',name);
  const b=loadBook();
  battleKind.fromOwner(6);
  if (rows) (pet?b.pets:b.people)[2]=rows;
  assert.ok(saveBook(b));
}
test('默认走日常，Boss 先复活、急救、群补、单补，镜子排在后面',()=>{
  const s=status('救援'), team=[unit(0),unit(1,0),unit(2,30),unit(3,65),unit(4,55),unit(10)];
  team[1].flags=F.MIRROR_READY;
  const run=()=>tacticCommand(s,0,team,50,false);
  assert.equal(run(),'J|3|1');
  configure('救援');
  const b=loadBook(); b.people[2].find(r=>r.action==='mirror').chance=100; saveBook(b);
  assert.equal(run(),'J|3|1');
  team[1].hp=60;
  assert.equal(run(),'J|1|2');
  assert.equal(run(),'J|2|14');
  assert.equal(run(),'J|0|1');
  assert.equal(run(),'H|A');
  beginSupportTurn(12);
  team[2].hp=85; team[3].hp=90; team[4].hp=90;
  assert.equal(run(),'J|1|1');
  assert.equal(run(),'J|0|1');
  beginSupportTurn(13);
  assert.equal(run(),'J|1|1');
});
test('指定队员、反方站位、技能换格、气力不足、禁用与抓捕保护',()=>{
  const s=status('后排'), team=[unit(10),unit(11,20),unit(12,45,'乙'),unit(1)];
  const heal={...rule('heal',50,'@乙'),source:'J滋润的精灵'};
  s.magics[1].slot=7;
  configure('后排',[{...rule('guard',100),enabled:false},heal,rule('attack')]);
  assert.equal(tacticCommand(s,10,team,20,true),'J|7|C');
  assert.equal(tacticCommand(s,10,team,0,true),undefined);
  assert.equal(tacticCommand(s,10,team,0,false),'H|1');
  assert.equal(battleKind.plan,2);
});
test('人物按条件概率逐条判定，职业技未中改用精灵，缺气用道具',t=>{
  const s=status('概率'), team=[unit(0),unit(10)];
  s.proSkills=[{slot:4,id:1,use:1,mp:15,name:'技能'}];
  s.magics.push(spell(4,'攻击','火',9));
  s.items=[{slot:12,name:'水',memo:'回复气力50',target:0,field:1}];
  configure('概率',[rule('mp',20),rule('skill',100,'weak',1,60),rule('magic')]);
  const roll=t.mock.method(Math,'random',()=>0.599);
  assert.equal(tacticCommand(s,0,team,40,false),'P|4|A');
  roll.mock.mockImplementation(()=>0.6);
  assert.equal(tacticCommand(s,0,team,40,false),'J|4|A');
  assert.equal(tacticCommand(s,0,team,10,false),'I|C|0');
});
test('出战宠独立判定，换宠缺技能跳过，抓捕不误放，治疗不重复',t=>{
  const team=[unit(0,50),unit(5),unit(10,81),unit(11,90)];
  const run=(moves=skills,catching=false)=>petCommand(moves,0,team,10,catching,200,'宠主');
  configure('宠主',[rule('治疗',65,'self'),{...rule('单体',100,'strong',1,30),source:'10'},rule('wait')],true);
  const roll=t.mock.method(Math,'random',()=>0.29);
  assert.equal(run(),'W|2|0');
  assert.equal(run(),'W|3|B');
  assert.equal(run([normal]),'W|FF|FF');
  assert.equal(run(skills,true),'W|0|A');
  roll.mock.mockImplementation(()=>0.30);
  assert.equal(run(),'W|FF|FF');
  assert.equal(battleKind.plan,2);
});
test('主角和伙伴共用同一套规则，人物按自身血量判断，战宠共用单体技能',()=>{
  const units=new Map([unit(0,100,'主角'),unit(1,50,'伙伴'),unit(5),unit(6),unit(10)].map(u=>[u.no,u]));
  units.get(1).flags=F.MIRROR_READY;
  configure('主角',[rule('guard',65),rule('attack',100,'weak')]);
  configure('主角',[rule('单体',100,'weak')],true);

  const sent=[];
  const ui=Object.assign(Object.create(BattleUI.prototype),{status:status('主角'),units,myNo:0,bpFlag:0,
    aiFirst:true,mp:50,needPet:true,onCommand:c=>sent.push(c),sub:{replaceChildren(){}},stopCountdown(){},log(){}});
  ui.runAi(false);
  const brain=new CompanionBrain({status:status('伙伴'),battleCommand:c=>sent.push(c)},()=> '主角');
  Object.assign(brain,{myNo:1,units,mp:50});
  brain.actTurn(0);
  assert.deepEqual(sent,['H|A','W|3|A','G','W|3|A']);
});
test('职业辅助按目标血线触发，舍己类保留自身安全线，抓宠不抢指令',()=>{
  const team=[unit(0),unit(5,40),unit(10)];
  const s=status('辅助');
  s.proSkills=[{slot:2,id:34,use:1,level:10,mp:5,name:'舍己为友'}];
  configure('辅助',[rule('protect',55,'pet')]);
  assert.equal(tacticCommand(s,0,team,20,false),'P|2|0');
  assert.equal(tacticCommand(s,0,team,20,true),undefined);
  team[0].hp=60;
  assert.equal(tacticCommand(s,0,team,20,false),'H|A');
});
test('指定出战宠换格不误用同类招式，血量不足跳过强攻',()=>{
  const team=[unit(0),unit(5),unit(10)];
  const moves=[normal,{id:50,slot:1,target:6},{id:51,slot:4,target:6}];
  configure('战宠',[{...rule('强攻',100,'weak'),source:'51'},rule('普攻',100,'weak')],true);
  const run=()=>petCommand(moves,0,team,10,false,100,'战宠');
  assert.equal(run(),'W|4|A');
  moves[2].slot=6;
  assert.equal(run(),'W|6|A');
  team[1].hp=59;
  assert.equal(run(),'W|0|A');
  team[1].hp=80;
  moves.pop();
  assert.equal(run(),'W|0|A');
});

test('旧主角方案合并，忽略旧选页，按主角隔离且保留原数据',()=>{
  selectRole('test','旧档');
  const key=dexKey('sa.tactics1.旧档');
  const raw=JSON.stringify({active:3,pages:[[],[rule('guard',36)],[],[],[]]});
  data.set(key,raw);
  data.set(dexKey('sa.petTactics1.旧档'),JSON.stringify({active:2,pages:[[],[],[rule('wait')],[],[]]}));
  const b=loadBook();
  assert.equal('active' in b,false);
  assert.equal(b.people[1][0].percent,36);
  assert.equal(b.pets[2][0].action,'wait');
  assert.ok(saveBook(b));
  assert.equal(data.get(key),raw);
  selectRole('test','另一个');
  assert.deepEqual(loadBook().people,presets());
  selectRole('test','旧档');
  assert.deepEqual(loadBook(),b);
});

test('日常练级和攻坚未命中时，主角和伙伴不能绕过镜子规则', async () => {
  const { battleKind } = await import('../src/ui/battle_support.ts');
  const { aiSetting } = await import('../src/ui/ai_setting.ts');
  selectRole('test','镜子检查');
  const book = loadBook(), setting = aiSetting(), old = setting.method[2];
  const run = (active,rows,first=-1) => {
    book.people[active]=rows;
    saveBook(book);
    setting.method[2]=first;
    battleKind.fromOwner(active===1 ? 1 : 6);
    const units=new Map([unit(0,100,'镜子检查'),unit(1,100,'伙伴'),unit(5),unit(6),unit(10)].map(u=>[u.no,{...u,flags:F.MIRROR_READY}]));
    const sent=[];
    const ui=Object.assign(Object.create(BattleUI.prototype),{status:status('镜子检查'),units,myNo:0,bpFlag:0,
      aiFirst:true,mp:50,needPet:true,onCommand:c=>sent.push(c),sub:{replaceChildren(){}},stopCountdown(){},log(){}});
    ui.runAi(false);
    const brain=new CompanionBrain({status:status('伙伴'),battleCommand:c=>sent.push(c)},()=> '镜子检查');
    Object.assign(brain,{myNo:1,units,mp:50});
    brain.actTurn(0);
    return sent.filter(c=>!c.startsWith('W|'));
  };
  try {
    assert.deepEqual(run(1,[rule('attack',100,'weak')]),['H|A','H|A']);
    assert.deepEqual(run(1,[rule('heal',45)]),['H|A','H|A']);
    assert.deepEqual(run(1,[{...rule('mirror'),enabled:false}],0),['H|A','H|A']);
    assert.deepEqual(run(2,[rule('mirror',100,'people',1,0),rule('auto')]),['H|A','H|A']);
    assert.equal(run(1,[rule('mirror')])[0],'J|0|0');
    assert.deepEqual(run(2,[],0),['H|A','H|A']);
  } finally { setting.method[2]=old; battleKind.fromOwner(1); }
});

test('日常人物和战宠仅在 Boss 战临时切攻坚',async()=>{
  const { battleKind } = await import('../src/ui/battle_support.ts');
  selectRole('test','切换');
  const b=loadBook(),team=[unit(0),unit(5),unit(10)];
  b.people[1]=[rule('attack',100,'weak')]; b.people[2]=[rule('guard',100)];
  b.pets[1]=[rule('普攻',100,'weak')]; b.pets[2]=[rule('wait')];
  data.set(dexKey('sa.teamTactics2'),JSON.stringify({...b,active:2}));
  const run=()=>[tacticCommand(status('切换'),0,team,50,false),petCommand(skills,0,team,10,false,100,'切换')];
  battleKind.fromOwner(1);
  battleKind.fromCompanion(6);
  assert.deepEqual(run(),['H|A','W|0|A']);
  battleKind.fromOwner(6);
  assert.deepEqual(run(),['G','W|FF|FF']);
  assert.deepEqual(loadBook(),b);
  battleKind.end();
  assert.deepEqual(run(),['H|A','W|0|A']);
});

test('51 个职业主动技按全队设置分类，按施法者自己的技能格和合法目标出招',()=>{
  const s=status('职业全表');
  const skill=[1,2,3,4,5,6,7,8,9,10,12,13,14,22,23,24,38,39,40,41,42,46,48,49,50,51,52,54,62,72];
  const protect=[15,16,17,21,34,35,36,37,47,56,57,59,60,61,66,67,68,69,70,71];
  const table={skill,protect,mp:[11]};
  const all=Object.values(table).flat();
  assert.equal(new Set(all).size,51);
  s.proSkills=Array.from({length:72},(_,i)=>({id:i+1,name:String(i+1),use:1,level:70,
    slot:10,mp:i===10?0:5}));
  s.items[6]={slot:6,type:25};
  for(const [action,ids] of Object.entries(table)){
    assert.deepEqual([...sources(s,action).keys()].filter(x=>x.startsWith('P')),ids.map(id=>'P'+id));
    for(const id of ids){
      beginSupportTurn(500+id);
      const team=[unit(0,id===40?10:85),unit(5,35),{...unit(10),ride:1,petHp:30},unit(11,0)];
      configure('职业全表',[{...rule(action,100,action==='skill'?'weak':'all'),source:'P'+id}]);
      const expected=id===49?11:id===57?5:[9,41].includes(id)?23:
        [2,3,4,7,8,72].includes(id)?21:id>=67&&id<=71?20:action==='skill'?10:0;
      assert.equal(tacticCommand(s,0,team,30,id===56,{trained:false}),
        'P|A|'+expected.toString(16).toUpperCase(),'技能 '+id);
    }
  }
});

test('职业技能条件不符继续下条，自动换气优先技能，驯服每场只用一次',()=>{
  const s=status('条件'), team=[unit(10),unit(0)];
  const run=(id,action='skill',capture)=>{
    s.proSkills=[{id,slot:3,use:1,mp:id===11?0:5,name:'招式'}];
    configure('条件',[{...rule(action,100,'all'),source:'P'+id},rule('attack')]);
    return tacticCommand(s,10,team,20,!!capture,capture);
  };
  for(const id of [38,40,49,54]) assert.equal(run(id),'H|0');
  team[1].flags=1<<2;
  assert.equal(run(52),'H|0');
  assert.equal(run(57,'protect'),'H|0');
  assert.equal(run(11,'mp'),'P|3|A');
  configure('条件',[rule('mp',50)]);
  assert.equal(tacticCommand(s,10,team,20,false),'P|3|A');
  team[0].hp=55;
  assert.equal(tacticCommand(s,10,team,20,false),'H|0');
  assert.equal(run(11,'mp'),'P|3|A');
  const capture={trained:false};
  assert.equal(run(56,'protect',capture),'P|3|A');
  assert.equal(run(56,'protect',capture),undefined);
});

test('两代旧策略把职业换气并入补气，保留开关、气线、概率、顺序和宠物配置',()=>{
  assert.equal(Object.hasOwn(actions,'blood'),false);
  assert.deepEqual(presets()[1].filter(r=>r.action==='mp').map(r=>[r.percent,r.source]),[[30,'P11'],[20,'']]);
  const old={...rule('blood',37,'people',1,63),enabled:false};
  const pages=[[],[rule('guard'),old,rule('mp',15)],[{...old,enabled:true}]];
  for(const legacy of [true,false]){
    const name='旧换气'+legacy;
    selectRole('test',name);
    const pets=[[],[],[rule('wait')]];
    if(legacy){
      data.set(dexKey('sa.tactics1.'+name),JSON.stringify({active:2,pages}));
      data.set(dexKey('sa.petTactics1.'+name),JSON.stringify({active:2,pages:pets}));
    }else saveBook({active:2,people:pages,pets});
    const b=loadBook(), converted={...old,action:'mp',target:'self',source:'P11'};
    assert.deepEqual(b,{people:[[],[rule('guard'),converted,rule('mp',15)],[{...converted,enabled:true}]],pets});
    saveBook(b);
    assert.deepEqual(loadBook(),b);
  }
});

test('自动补气优先嗜血，指定的后续道具规则仍生效',()=>{
  const s=status('换气兜底'),me=unit(0);
  s.proSkills=[{id:11,use:1,slot:3,mp:0,level:1}];
  s.items=[{slot:9,name:'气药',memo:'气回复50',target:0}];
  const run=()=>tacticCommand(s,0,[me,unit(10)],10,false);
  configure('换气兜底',[rule('mp',20)]);
  assert.equal(run(),'P|3|0');
  configure('换气兜底',[{...rule('mp',30),source:'P11'},{...rule('mp',20),source:'I气药'}]);
  assert.equal(run(),'P|3|0');
  me.hp=10; // 换不到一点气时才继续找药
  assert.equal(run(),'I|9|0');
});

test('职业换气使用本人技能格和气线，兼容旧指定，抓宠时跳过，点名嗜血按气线执行',()=>{
  const s=status('换气'), me=unit(2), skill={id:11,use:1,slot:12,mp:0,level:1};
  s.proSkills=[skill];
  const run=(mp=0,catching=false)=>tacticCommand(s,2,[me,unit(10)],mp,catching);
  for(const row of [rule('blood',30),{...rule('mp',30),source:'P11'}]){
    configure('换气',[row]);
    me.hp=100; skill.level=1;
    assert.equal(run(30),'H|A');
    assert.equal(run(29),'P|C|2');
    assert.equal(run(0,true),undefined);
    me.hp=60; assert.equal(run(),'P|C|2');
    me.hp=80; assert.equal(run(),'P|C|2');
    skill.level=100; assert.equal(run(),'P|C|2');
    me.hp=100; assert.equal(run(),'P|C|2');
    skill.use=0; assert.equal(run(),'H|A'); skill.use=1;
  }
});

test('战斗两边五人五宠保留中间队长，二十个位置均在画面内且相互错开',()=>{
  const points=Array.from({length:20},(_,i)=>battlePos(i));
  for(const [i,[x,y]] of points.entries()){
    assert.ok(x>=45 && x<=675 && y>=100 && y<=432);
    for(const [a,b] of points.slice(0,i)) assert.ok(Math.hypot(a-x,b-y)>=72);
  }
  for(const i of [0,5,10,15]) assert.equal(points[i][0]*2,points[i+3][0]+points[i+4][0]);
});

test('镜子只在有技能、气和目标时全队判一次，跨场重复回合号也重置',t=>{
  const rows=[rule('mirror',100,'people',1,30),rule('attack')];
  configure('全队镜子',rows);
  const units=[unit(0),unit(1),unit(2),unit(3),unit(4),unit(10)];
  const act=(i,mp=50)=>tacticCommand(status('全队镜子'),i,units,mp,false);
  const roll=t.mock.method(Math,'random',()=>.30);
  beginSupportTurn(0);
  assert.equal(act(0),'H|A');
  for(const u of units) u.flags=F.MIRROR_READY;
  assert.equal(act(0,0),'H|A');
  assert.equal(roll.mock.callCount(),0);
  for(let i=0;i<5;i++) assert.equal(act(i),'H|A');
  assert.equal(roll.mock.callCount(),1);
  roll.mock.mockImplementation(()=>.299);
  beginSupportTurn(1);
  assert.equal(act(1),'J|0|0');
  units[0].hp=90;
  beginSupportTurn(1);
  assert.equal(act(0),'H|A');
  assert.equal(roll.mock.callCount(),2);
  battleKind.end();
  battleKind.fromOwner(6);
  beginSupportTurn(1);
  assert.equal(act(0),'J|0|0');
  battleKind.end();
});

test('旧选页不锁定策略，五人五宠连续三场按开战消息自动切换，未命中不重抽',async t=>{
  const { aiMode }=await import('../src/ui/ai_mode.ts');
  t.mock.getter(aiMode,'on',()=>true);
  t.mock.method(Math,'random',()=>0);
  selectRole('test','连续三场');
  const book=loadBook();
  book.people[1]=[rule('attack',100,'weak')];
  book.people[2]=[rule('guard',100)];
  book.pets[1]=[rule('普攻',100,'weak')];
  book.pets[2]=[rule('wait')];
  const save=active=>data.set(dexKey('sa.teamTactics2'),JSON.stringify({...book,active}));
  const sent=[];
  const names=['队长','甲','乙','丙','丁'];
  const units=new Map([...names.map((name,i)=>unit(i,100,name)),...[5,6,7,8,9,10].map(i=>unit(i))].map(u=>[u.no,u]));
  const ui=Object.assign(Object.create(BattleUI.prototype),{status:status('队长'),units,myNo:0,bpFlag:0,
    mp:50,onCommand:c=>sent.push(c),sub:{replaceChildren(){}},stopCountdown(){},log(){},render(){}});
  const brains=names.slice(1).map(name=>new CompanionBrain({status:status(name),battleCommand:c=>sent.push(c)},()=> '队长'));
  const run=(en,expected)=>{
    sent.length=0;
    battleKind.fromOwner(en);
    for(const [i,brain] of brains.entries()){
      brain.onEncounter(en);
      brain.onBattleLine('BP|'+(i+1)+'|0|32');
      brain.units=new Map(units);
      brain.onBattleLine('BA|0|0');
    }
    ui.turn=-1; ui.aiFirst=true;
    ui.process('BA|0|0');
    assert.deepEqual(sent,Array(5).fill(expected).flat());
    battleKind.end();
  };
  for(const active of [0,1,2]){
    save(active);
    run(1,['H|A','W|0|A']);
    run(6,['G','W|FF|FF']);
    run(1,['H|A','W|0|A']);
  }
  book.people[2]=[rule('heal',100,'all',1,0)];
  book.pets[2]=[rule('治疗',100,'all',1,0)];
  units.get(0).hp=10;
  save(2);
  run(6,['H|A','W|0|A']);
});

test('日常、Boss、再切日常，自动补气按本人技能和物品决定，低血及抓宠不换血',()=>{
  selectRole('test','全队自动补气');
  const book=loadBook();
  book.people[1]=book.people[2]=[rule('mp',30)];
  saveBook(book);
  const s=status('队长'), helper=status('伙伴');
  const units=[unit(0,100,'队长'),unit(1,100,'伙伴'),unit(10)];
  const potion={slot:12,name:'气力药',memo:'气力回复50',field:1,target:0};
  s.items=helper.items=[{...potion,slot:9,field:2},{...potion,slot:10,memo:'气绝回复'},potion];
  const learned={id:11,slot:3,name:'嗜血成性',level:1,mp:0,use:1};
  for(const en of [1,6,1]){
    battleKind.fromOwner(en);
    s.proSkills=[learned]; helper.proSkills=[];
    const run=(actor,no,hp=100,catching=false)=>tacticCommand(actor,no,units.map(u=>u.no===no?{...u,hp}:u),10,catching);
    assert.equal(run(s,0),'P|3|0');
    assert.equal(run(helper,1),'I|C|1');
    s.proSkills=[]; helper.proSkills=[{...learned,slot:10}];
    assert.equal(run(s,0),'I|C|0');
    assert.equal(run(helper,1),'P|A|1');
    assert.doesNotMatch(run(helper,1,60)??'',/^[PI]\|/);
    assert.doesNotMatch(run(helper,1,100,true)??'',/^[PI]\|/);
    battleKind.end();
  }
});

test('日常和 Boss 点名嗜血优先于攻击，自动补气仍保护血线',()=>{
  const s=status('法师'), me=unit(0,80);
  s.proSkills=[{id:11,use:1,slot:3,mp:0,level:100}];
  s.magics=[spell(1,'攻击','',9)];
  selectRole('test','法师');
  const b=loadBook();
  for(const en of [1,6]){
    battleKind.fromOwner(en);
    const row={...rule('mp',50,'self'),source:'P11'};
    b.people[battleKind.plan]=[row,rule('magic',100,'weak')];
    saveBook(b);
    const run=mp=>tacticCommand(s,0,[me,unit(10)],mp,false);
    assert.equal(run(49),'P|3|0');
    assert.equal(run(0),'P|3|0');
    assert.equal(run(50),'J|1|A');
    row.source='';
    saveBook(b);
    assert.equal(run(49),'J|1|A');
  }
});
test('指定水灵滋润 100 常驻，满血、已有治疗也不普攻，换宠和普通血线照旧',()=>{
  const team=[unit(0),unit(5),unit(10)];
  const water=[normal,{id:602,slot:2,target:2,field:1}];
  const run=(moves=water)=>petCommand(moves,0,team,10,false,0,'水魔');
  selectRole('test','水魔');
  const b=loadBook();
  for(const en of [1,6]){
    battleKind.fromOwner(en);
    const row={...rule('治疗',100,'all'),source:'602'};
    b.pets[battleKind.plan]=[row];
    saveBook(b);
    team[0].hp=100;
    assert.equal(run(),'W|2|14');
    team[0].hp=80;
    assert.equal(run(),'W|2|14');
    assert.equal(run([normal]),'W|0|A');
    row.percent=70;
    saveBook(b);
    assert.equal(run(),'W|0|A');
  }
});

test('日常回合按顺序发出群补、嗜血或攻击，水魔每轮群补',async t=>{
  const { aiMode }=await import('../src/ui/ai_mode.ts');
  t.mock.getter(aiMode,'on',()=>true);
  selectRole('test','实战指令');
  const b=loadBook(), s=status('实战指令'), sent=[];
  b.people[1]=[rule('group',70,'people'),{...rule('mp',50,'self'),source:'P11'},rule('magic',100,'weak')];
  b.pets[1]=[{...rule('治疗',100,'all'),source:'602'}];
  saveBook(b);
  s.proSkills=[{id:11,use:1,slot:3,mp:0,level:100}];
  s.magics.push(spell(4,'攻击','',9));
  s.petSkills=[[normal,{id:602,slot:2,target:2,field:1}]];
  const me=unit(0), units=new Map([me,unit(5),unit(10)].map(u=>[u.no,u]));
  const ui=Object.assign(Object.create(BattleUI.prototype),{status:s,units,myNo:0,bpFlag:0,
    turn:-1,aiFirst:true,onCommand:c=>sent.push(c),sub:{replaceChildren(){}},stopCountdown(){},log(){},render(){}});
  battleKind.fromOwner(1);
  for(const [turn,hp,mp,cmd] of [[0,65,49,'J|2|14'],[1,80,49,'P|3|0'],[2,65,0,'P|3|0'],[3,100,50,'J|4|A']]){
    me.hp=hp; ui.mp=mp;
    ui.process('BA|0|'+turn);
    assert.deepEqual(sent.splice(0),[cmd,'W|2|14']);
  }
  battleKind.end();
});

test('点名全体补血按当前血量判断，未指定的群补仍避免重复，缺气时按下一条换气',()=>{
  selectRole('test','双法师');
  const book=loadBook(), group={...rule('group',90,'people',2),source:'J恩惠的精灵 Lv4'};
  const team=[0,1,2,3,4,10].map(i=>({...unit(i,600),maxHp:1000}));
  const act=(i,mp=50)=>{
    const s=status('法师'+i);
    s.magics=[spell(2,'恩惠的精灵 Lv4','耐久力回复 320 (一方全体)',8)];
    s.proSkills=[{id:11,use:1,slot:3,mp:0,level:100}];
    return tacticCommand(s,i,team,mp,false);
  };
  for(const en of [1,6]){
    battleKind.fromOwner(en);
    const rows=book.people[battleKind.plan]=[group,{...rule('mp',50,'self'),source:'P11'},rule('attack')];
    for(const source of ['J恩惠的精灵 Lv4','']){
      rows[0]={...group,source}; saveBook(book); beginSupportTurn(source?1:2);
      assert.equal(act(1),'J|2|14');
      assert.equal(act(0),source?'J|2|14':'H|A');
    }
    rows[0]=group; saveBook(book); beginSupportTurn(3);
    assert.equal(act(1,0),'P|3|1');
    assert.equal(act(0),'J|2|14');
    rows[0]={...group,chance:0}; saveBook(book);
    assert.equal(act(1),'H|A');
    rows[0]={...group,percent:60}; saveBook(book);
    assert.equal(act(1),'H|A');
    battleKind.end();
  }
});

test('最后一项练满后自动退出，下次野战出手按原策略使用满级技能', async t => {
  const { trainingFor, saveTraining } = await import('../src/ui/training_store.ts');
  selectRole('test','练满恢复');
  battleKind.fromOwner(1);
  t.after(() => battleKind.end());
  const s = status('练满恢复'), team = [unit(0),unit(10)];
  s.prof = {cls:2};
  s.proSkills = [{slot:3,id:6,use:1,mp:10,level:100},{slot:4,id:1,use:1,mp:10,level:99.99}];
  const book = loadBook();
  book.people[1] = [rule('skill')];
  saveBook(book);
  const original = loadBook();
  const act = () => tacticCommand(s,0,team,50,false);
  saveTraining(s,{enabled:true,ids:[]});
  assert.deepEqual(trainingFor(s),{enabled:true,ids:[]});
  saveTraining(s,{enabled:true,ids:[6,1]});
  assert.equal(act(),'P|4|A');
  assert.deepEqual(trainingFor(s),{enabled:true,ids:[1]});
  s.proSkills[1].level = 100;
  assert.equal(act(),'P|3|A');
  assert.deepEqual(trainingFor(s),{enabled:false,ids:[]});
  assert.deepEqual(loadBook(),original);
});

test('勾选只限制日常职业攻击自动选招，按50%判一次，气够就放，否则继续下一条', async t => {
  const { saveTraining } = await import('../src/ui/training_store.ts');
  selectRole('test','日常勾选');
  battleKind.fromOwner(1);
  t.after(() => battleKind.end());
  const team = [unit(0),unit(1),unit(10,90),unit(11,10)];
  const book = loadBook();
  book.people[1] = [rule('skill',100,'weak',2,50),rule('magic',100,'strong'),rule('attack')];
  book.people[2] = [rule('skill',100,'strong')];
  saveBook(book);
  const actors = ['日常勾选','伙伴'].map((name,i) => {
    const s=status(name);
    s.prof={cls:2};
    s.proSkills=[1,6].map((id,slot)=>({slot,id,use:1,mp:15,level:10}));
    s.magics.push(spell(4,'攻击','火',9));
    saveTraining(s,{enabled:true,ids:[i?1:6]});
    return s;
  });
  let roll=0;
  t.mock.method(Math,'random',()=>roll);
  const run=(i=0,mp=15,field=team)=>tacticCommand(actors[i],i,field,mp,false);
  for(let n=0;n<100;n++){
    roll=n/100;
    assert.equal(run(),n<50?'P|1|B':'J|4|A');
    assert.equal(run(1),n<50?'P|0|B':'J|4|A');
  }
  roll=0;
  assert.equal(run(0,14),'J|4|A');
  assert.equal(run(0,15,team.slice(0,3)),'J|4|A');
  saveTraining(actors[0],{enabled:true,ids:[]});
  assert.equal(run(),'J|4|A');
  book.people[1][0].source='P6';
  saveBook(book);
  assert.equal(run(),'P|1|B');
  book.people[1][0].enabled=false;
  saveBook(book);
  assert.equal(run(1),'J|4|A');
  battleKind.fromOwner(6);
  assert.equal(run(),'P|0|A');
});

test('日常禁用按成员生效，满级仍可补气，指定、Boss 和恢复不受限', async t => {
  const { saveTraining, trainingFor, autoSkills } = await import('../src/ui/training_store.ts');
  selectRole('test','日常禁用');
  battleKind.fromOwner(1);
  t.after(() => battleKind.end());
  t.mock.method(Math,'random',()=>.1);
  const s = status('阿什');
  s.prof = {cls:2};
  s.proSkills = [{slot:3,id:6,use:1,mp:10,level:100},{slot:4,id:11,use:1,mp:0,level:100}];
  const book = loadBook();
  book.people[1] = [rule('mp',30),rule('skill',70,'strong',1,90)];
  book.people[2] = [rule('skill')];
  saveBook(book);
  const act = (mp=50, actor=s) => tacticCommand(actor,0,[unit(0),unit(10)],mp,false);
  saveTraining(s,{enabled:true,ids:[6],blocked:[6]});
  assert.equal(act(),'H|A');
  assert.deepEqual(trainingFor(s),{enabled:false,ids:[],blocked:[6]});
  assert.deepEqual(autoSkills(s).map(k=>k.id),[11]);
  assert.equal(act(10),'P|4|0');
  assert.equal(act(50,{...s,player:{...s.player,name:'乙'}}),'P|3|A');
  battleKind.fromOwner(6);
  assert.equal(act(),'P|3|A');
  battleKind.fromOwner(1);
  book.people[1][1].source='P6';
  saveBook(book);
  assert.equal(act(),'P|3|A');
  book.people[1][1].source='';
  saveBook(book);
  saveTraining(s,{enabled:false,ids:[],blocked:[]});
  assert.equal(act(),'P|3|A');
});

test('战宠防御只使用已学的防御技能，未学时走下一条',()=>{
  configure('防守',[rule('petGuard'),rule('wait')],true);
  const team=[unit(0),unit(5),unit(10)];
  const use=moves=>petCommand(moves,0,team,10,false,100,'防守');
  assert.equal(use([normal,{id:2,field:1,slot:3,target:5}]),'W|3|5');
  assert.equal(use([normal]),'W|FF|FF');
});
