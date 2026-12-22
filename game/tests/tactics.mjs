import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port:'5280' };
globalThis.window = {};
const data = new Map();
globalThis.localStorage = { getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v) };
const { BattleUI, battlePos } = await import('../src/ui/battle.ts');
const { CompanionBrain } = await import('../src/companion/brain.ts');
const { selectRole, dexKey } = await import('../src/store.ts');
const { loadBook, saveBook, rule } = await import('../src/ui/tactics_book.ts');
const { tacticCommand, sources } = await import('../src/ui/tactics.ts');
const { F, beginSupportTurn } = await import('../src/ui/battle_support.ts');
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
  b.active=2;
  if (rows) (pet?b.pets:b.people)[2]=rows;
  assert.ok(saveBook(b));
}
test('默认不接管，Boss 先复活、急救、群补、单补，镜子排在后面',()=>{
  const s=status('救援'), team=[unit(0),unit(1,0),unit(2,30),unit(3,65),unit(4,55),unit(10)];
  team[1].flags=F.MIRROR_READY;
  const run=()=>tacticCommand(s,0,team,50,false);
  assert.equal(run(),undefined);
  configure('救援');
  assert.equal(run(),'J|3|1');
  team[1].hp=60;
  assert.equal(run(),'J|1|2');
  assert.equal(run(),'J|2|14');
  assert.equal(run(),'J|0|1');
  assert.equal(run(),undefined);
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
  assert.equal(loadBook().active,2);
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
  assert.equal(loadBook().active,2);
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
  assert.equal(tacticCommand(s,0,team,20,false),undefined);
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

test('旧主角方案合并，废弃页回默认，按主角隔离且保留原数据',()=>{
  selectRole('test','旧档');
  const key=dexKey('sa.tactics1.旧档');
  const raw=JSON.stringify({active:3,pages:[[],[rule('guard',36)],[],[],[]]});
  data.set(key,raw);
  data.set(dexKey('sa.petTactics1.旧档'),JSON.stringify({active:2,pages:[[],[],[rule('wait')],[],[]]}));
  const b=loadBook();
  assert.equal(b.active,0);
  assert.equal(b.people[1][0].percent,36);
  assert.equal(b.pets[2][0].action,'wait');
  b.active=1;
  assert.ok(saveBook(b));
  assert.equal(data.get(key),raw);
  selectRole('test','另一个');
  assert.equal(loadBook().active,0);
  selectRole('test','旧档');
  assert.deepEqual(loadBook(),b);
});

test('日常练级和攻坚未命中时，主角和伙伴不能绕过镜子规则', async () => {
  const { battleKind } = await import('../src/ui/battle_support.ts');
  const { aiSetting } = await import('../src/ui/ai_setting.ts');
  selectRole('test','镜子检查');
  const book = loadBook(), setting = aiSetting(), old = setting.method[2];
  const run = (active,rows,first=-1) => {
    book.active=active;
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
    assert.equal(run(0,[])[0],'J|0|0');
  } finally { setting.method[2]=old; battleKind.fromOwner(1); }
});

test('日常人物和战宠仅在 Boss 战临时切攻坚',async()=>{
  const { battleKind } = await import('../src/ui/battle_support.ts');
  selectRole('test','切换');
  const b=loadBook(),team=[unit(0),unit(5),unit(10)];
  b.active=1;
  b.people[1]=[rule('attack',100,'weak')]; b.people[2]=[rule('guard',100)];
  b.pets[1]=[rule('普攻',100,'weak')]; b.pets[2]=[rule('wait')];
  assert.ok(saveBook(b));
  const run=()=>[tacticCommand(status('切换'),0,team,50,false),petCommand(skills,0,team,10,false,100,'切换')];
  battleKind.fromOwner(1);
  assert.deepEqual(run(),['H|A','W|0|A']);
  battleKind.fromOwner(6);
  assert.deepEqual(run(),['G','W|FF|FF']);
  assert.equal(loadBook().active,1);
  assert.equal(battleKind.plan(0),0);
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

test('职业技能条件不符继续下条，换气只在指定时使用，驯服每场只用一次',()=>{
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
  assert.equal(tacticCommand(s,10,team,20,false),undefined);
  team[0].hp=55;
  assert.equal(run(11,'mp'),'H|0');
  const capture={trained:false};
  assert.equal(run(56,'protect',capture),'P|3|A');
  assert.equal(run(56,'protect',capture),undefined);
});

test('职业换气使用本人技能格和气线，兼容旧指定，抓宠和扣血过多时跳过',()=>{
  const s=status('换气'), me=unit(2), skill={id:11,use:1,slot:12,mp:0,level:1};
  s.proSkills=[skill];
  const run=(mp=0,catching=false)=>tacticCommand(s,2,[me,unit(10)],mp,catching);
  for(const row of [rule('blood',30),{...rule('mp',30),source:'P11'}]){
    configure('换气',[row]);
    me.hp=100; skill.level=1;
    assert.equal(run(30),undefined);
    assert.equal(run(29),'P|C|2');
    assert.equal(run(0,true),undefined);
    me.hp=60; assert.equal(run(),undefined);
    me.hp=80; assert.equal(run(),'P|C|2');
    skill.level=100; assert.equal(run(),undefined);
    me.hp=100; assert.equal(run(),'P|C|2');
    skill.use=0; assert.equal(run(),undefined); skill.use=1;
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
