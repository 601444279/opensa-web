import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port:'5280' };
globalThis.window = {};
const data = new Map();
globalThis.localStorage = { getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v) };
const { BattleUI } = await import('../src/ui/battle.ts');
const { CompanionBrain } = await import('../src/companion/brain.ts');
const { selectRole, dexKey } = await import('../src/store.ts');
const { loadBook, saveBook, rule } = await import('../src/ui/tactics_book.ts');
const { tacticCommand } = await import('../src/ui/tactics.ts');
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
