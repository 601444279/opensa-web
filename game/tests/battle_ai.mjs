import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseAction } from '../src/ui/battle_ai.ts';
import { attackMagic, battleKind, beginSupportTurn, supportAction } from '../src/ui/battle_support.ts';

import { petCommand, petGroups, petWeights } from '../src/ui/pet_ai.ts';
const skill = (id,slot=1,target=6) => ({id,slot,target,field:1});
const unit = no => ({no,hp:100,maxHp:100,flags:0,dead:false});

const attack = skill(1,0);
const team = () => [unit(0),unit(5),unit(10),unit(11)];

test('388 个宠技编号分类互斥，权重合计为 100', () => {
  const ids = Object.values(petGroups).flat();
  assert.equal(ids.length,388);
  assert.equal(new Set(ids).size,ids.length);
  for (const mode of [0,1]) assert.equal(Object.values(petWeights).reduce((sum,w)=>sum+w[mode],0),100);
});

test('普通战 35%、Boss 55%，抓宠不抽招，增加同类技能不抬高类别概率', t => {
  let roll = 0;
  t.mock.method(Math,'random',()=>roll);
  const skills=[attack,skill(10),skill(11,2),skill(50,3)];
  for (const [kind,expected] of [[1,35],[6,55]]) {
    battleKind.fromOwner(kind);
    let count=0;
    for(let i=0;i<100;i++) {
      roll=i/100;
      if(petCommand(skills,0,team(),10,false)!=='W|0|A') count++;
      assert.equal(petCommand(skills,0,team(),10,true),'W|0|A');
    }
    assert.equal(count,expected);
  }
  const rolls=[0,0.6,0];
  t.mock.method(Math,'random',()=>rolls.shift());
  assert.equal(petCommand(skills,0,team(),10,false),'W|3|A');
});

test('主角连击与背水之战，低血避免降防，无普攻仍使用合适技能', t => {
  t.mock.method(Math,'random',()=>0);
  battleKind.fromOwner(6);
  const units=team();
  const ctx={myNo:0,units:new Map(units.map(u=>[u.no,u])),mp:100,maxMp:100,
    items:[],magics:[],hasBattlePet:true,petSkills:[attack,skill(10)],first:false};
  const set={method:[],target:[],limit:[30,30]};
  assert.equal(chooseAction(ctx,set).pet,'W|1|A');
  assert.equal(chooseAction({...ctx,catching:true},set).pet,'W|0|A');
  const cast=k=>petCommand([attack,k],0,units,10,false);
  assert.equal(cast(skill(50)),'W|1|A');
  units[1].hp=79;
  assert.equal(cast(skill(670)),'W|0|A');
  units[1].hp=59;
  assert.equal(cast(skill(51)),'W|0|A');
  assert.equal(cast(skill(503)),'W|1|A');
  assert.equal(cast(skill(623)),'W|0|A');
  assert.equal(petCommand([skill(30)],0,units,10,false),'W|1|A');
  for (const id of [130,200,301,559,573,582,607,999]) assert.equal(cast(skill(id)),'W|0|A');
  assert.equal(cast({...skill(11),field:2}),'W|0|A');
});

test('异常不重复，治疗和净化选友方，群攻和一排按双方站位发送', t => {
  t.mock.method(Math,'random',()=>0);
  battleKind.fromOwner(6);
  const units=team();
  const cast=(id,type=6)=>petCommand([attack,skill(id,2,type)],0,units,10,false);
  units[2].flags=8;
  assert.equal(cast(61),'W|2|B');
  units[3].flags=8;
  assert.equal(cast(61),'W|0|A');
  assert.equal(cast(561,3),'W|2|15');
  assert.equal(cast(801,8),'W|2|17');
  assert.equal(cast(522,2),'W|0|A');
  units[0].flags=64;
  assert.equal(cast(522,2),'W|2|14');
  units[0].hp=25;
  assert.equal(cast(661,1),'W|2|0');
  assert.equal(cast(523,2),'W|0|A');
  battleKind.fromOwner(6);
  assert.equal(cast(523,2),'W|2|14');
  units[3].hp=0;
  assert.equal(cast(561,3),'W|0|A');
  const other=[unit(10),unit(15),unit(0),unit(5)];
  assert.equal(petCommand([attack,skill(561,1,3)],10,other,0,false),'W|1|14');
  assert.equal(petCommand([attack,skill(801,1,8)],10,other,0,false),'W|1|1A');
});

test('伙伴野战按比例用攻击精灵，留复活和治疗气力，残血不浪费单体法术', t => {
  t.mock.method(Math,'random',()=>0);
  const enemy = unit(10);
  const cast = mp => attackMagic({myNo:1,units:[unit(1),enemy].values(),mp,pickEnemy:()=>10,
    magics:['攻击','气绝回复','耐久力回复'].map((memo,slot)=>({slot,memo,target:slot?1:9,mp:10,field:1}))});
  battleKind.fromOwner(1);
  assert.equal(cast(100),null);
  battleKind.fromOwner(6);
  assert.equal(cast(29),null);
  assert.equal(cast(30),'J|0|A');
  enemy.hp=19;
  assert.equal(cast(100),null);
});

test('Boss 异常精灵共用 15% 概率，单体优先高血敌人，全体只打敌方', t => {
  let roll = 0;
  t.mock.method(Math,'random',()=>roll);
  const poison = {slot:2,name:'猛毒的精灵 Lv3',memo:'中毒状态4回合前后 (单人)',target:1,mp:10,field:1};
  const stone = {...poison,slot:3,name:'石化的精灵 Lv1',target:8,memo:'石化状态 3回合前后 (一方全体)'};
  const units = [unit(0),{...unit(10),hp:30},unit(11)];
  const cast = (magics,mp=100) => attackMagic({myNo:0,units:units.values(),mp,magics,pickEnemy:()=>10});
  battleKind.fromOwner(1);
  assert.equal(cast([poison]),null);
  battleKind.fromOwner(6);
  assert.equal(cast([poison]),'J|2|B');
  assert.equal(cast([stone]),'J|3|15');
  units[2].flags=8;
  assert.equal(cast([poison]),'J|2|A');
  units[1].hp=19;
  assert.equal(cast([poison]),null);
  units[1].hp=30;
  assert.equal(cast([poison,{...poison,name:'滋润的精灵 Lv2',memo:'耐久力回复 130'}],15),null);
  let count=0;
  for(let i=0;i<100;i++) {
    roll=i/100;
    if(cast([poison,stone])) count++;
  }
  assert.equal(count,15);
  assert.equal(cast([poison,{...stone,target:9,name:'火球'}]),'J|3|A');
});

test('自动战斗不会拿睡眠当净化，真实净化优先，抓宠时不随机施法', t => {
  t.mock.method(Math,'random',()=>0);
  battleKind.fromOwner(6);
  const sleep = {slot:0,name:'睡眠的精灵 Lv1',memo:'睡眠状态 3回合前后 (单人)',target:1,mp:10,field:1};
  const ctx = {myNo:0,units:new Map([[0,unit(0)],[1,{...unit(1),flags:32}],[10,unit(10)]]),
    mp:100,maxMp:100,items:[],magics:[sleep],hasBattlePet:false,petSkills:[],first:false};
  const set = {method:[],target:[],limit:[30,30]};
  assert.equal(chooseAction(ctx,set).player,'J|0|A');
  assert.equal(chooseAction(ctx,set).label,sleep.name);
  assert.equal(chooseAction({...ctx,catching:true},set).player,'H|A');
  ctx.magics.push({...sleep,slot:1,name:'净化精灵(睡眠)Lv1',memo:'睡眠状态回复 (单人)'});
  assert.equal(chooseAction(ctx,set).player,'J|1|1');
});

test('上回合队友倒下，其余满血，先复活，不能复活就不放滋润', () => {
  const units = [{...unit(0),hp:0,flags:2},unit(1),unit(2),unit(5)];
  const heal = {slot:1,mp:16,field:0,target:1,memo:'耐久力回复 260 (单人)'};
  const revive = {slot:4,mp:35,field:1,target:1,memo:'气绝状态回复 300 (单人)'};
  const act = (mp, myNo=1, magics=[heal,revive]) =>
    supportAction({myNo,units,mp,magics,items:[],healBelow:0.4})?.cmd;
  battleKind.fromOwner(6);
  beginSupportTurn(1);
  assert.equal(act(100,1,[heal]),undefined);
  assert.equal(act(34),undefined);
  assert.equal(act(35),'J|4|0');
  assert.equal(act(100,2),undefined);
  beginSupportTurn(2);
  assert.equal(act(100,2),'J|4|0');
  units[0].hp=10;
  assert.equal(act(100,1,[heal]),undefined);
  units[0].flags=0;
  assert.equal(act(100),'J|1|0');
  units[1].hp=0;
  assert.equal(act(100),undefined);
});

test('镜子保护人、宠各自当前血最少的一位，跨回合看剩余反射，不顺延到其他人', () => {
  const ready = 1 << 19;
  const mirror = {slot:2,name:'镜子的精灵 Lv2',memo:'攻击反射2次 (单人)',target:1,mp:10,field:1};
  const units = [unit(0),unit(1),unit(2),unit(5),unit(6),unit(10)].map(u=>({...u,flags:ready}));
  units[0].maxHp=500;
  units[1].hp=70;
  units[2].flags|=2;
  units[2].hp=1;
  units[4].hp=50;
  units[5].hp=9;
  const cast = (myNo,magics=[mirror],mp=100) => attackMagic({myNo,units,mp,magics,pickEnemy:()=>10});
  battleKind.fromOwner(1);
  assert.equal(cast(0),null);
  battleKind.fromOwner(6);
  beginSupportTurn(1);
  assert.equal(cast(0,[mirror,{...mirror,name:'滋润的精灵',memo:'耐久力回复 100'}],19),null);
  assert.equal(cast(0),'J|2|1');
  assert.equal(cast(1),'J|2|6');
  assert.equal(cast(0),null);
  beginSupportTurn(2);
  units[1].flags=units[4].flags=0;
  assert.equal(cast(0),null);
  units[4].flags=ready;
  assert.equal(cast(0),'J|2|6');
  beginSupportTurn(3);
  units[1].flags=ready;
  assert.equal(cast(0,[mirror,{...mirror,name:'全体镜子的精灵 Lv1',slot:3,target:8}]),'J|3|14');
  assert.equal(cast(1),null);
});

test('反方站位自动镜子不抢急救、抓宠，混乱仍指向对方', t => {
  t.mock.method(Math,'random',()=>0);
  battleKind.fromOwner(6);
  const mirror={slot:0,name:'镜子的精灵 Lv1',target:1,mp:10,field:1,memo:'攻击反射1次 (单人)'};
  const units=new Map([[10,{...unit(10),flags:1<<19}],[15,{...unit(15),hp:15,flags:1<<19}],[0,unit(0)]]);
  const ctx={myNo:10,units,mp:100,maxMp:100,items:[],magics:[mirror,{...mirror,slot:1,name:'滋润的精灵',memo:'耐久力回复 100'}],hasBattlePet:false,petSkills:[],first:false};
  const set={method:[],target:[],limit:[30,30]};
  assert.equal(chooseAction(ctx,set).player,'J|1|F');
  units.get(15).hp=100;
  assert.equal(chooseAction({...ctx,catching:true},set).player,'H|0');
  assert.equal(chooseAction(ctx,set).player,'J|0|A');
  assert.equal(chooseAction(ctx,set).player,'J|0|F');
  ctx.magics.push({...mirror,slot:2,name:'混乱的精灵 Lv1',memo:'混乱状态 3回合前后 (单人)'});
  assert.equal(chooseAction(ctx,set).player,'J|2|0');
});

test('职业技能按战况选目标，保留治疗气力，略过抓宠和弱怪', t => {
  t.mock.method(Math,'random',()=>0);
  battleKind.fromOwner(6);
  beginSupportTurn(3);
  const units = team();
  units.push(unit(12));
  for (const u of units) if (u.no >= 10) u.hp = u.maxHp = 600;
  const ctx = {myNo:0,units:new Map(units.map(u=>[u.no,u])),mp:40,maxMp:100,playerAtk:120,
    items:[],magics:[],hasBattlePet:false,petSkills:[],first:false};
  const set={method:[],target:[],limit:[30,30]};
  const pro = (id,slot=0) => ({id,slot,level:10,use:1,mp:10,name:'职业'+id});
  const cast = (...proSkills) => chooseAction({...ctx,proSkills},set);
  assert.equal(cast(pro(1),pro(7,12)).player,'P|C|15');
  assert.equal(cast(pro(1)).label,'职业1');
  assert.equal(cast(pro(23)).player,'P|0|A');
  assert.equal(cast(pro(24,2),pro(23)).player,'P|2|A');
  assert.equal(cast(pro(48)).player,'P|0|A');
  beginSupportTurn(6);
  assert.equal(cast(pro(46)).player,'P|0|A');
  assert.equal(cast(pro(46)).player,'P|0|B');
  units[0].hp=75;
  assert.equal(cast(pro(47)).player,'P|0|0');
  units[1].hp=50;
  assert.equal(cast(pro(34),pro(22,1)).player,'P|0|0');
  ctx.catching=true;
  assert.match(cast(pro(7)).player,/^H/);
  ctx.catching=false;
  ctx.magics=[{name:'滋润的精灵',field:1,memo:'耐久力回复 100',mp:31,slot:0,target:1}];
  assert.match(cast(pro(1)).player,/^H/);
  ctx.magics=[];
  battleKind.fromOwner(1);
  assert.equal(cast(pro(1)).player,'P|0|A');
  for(const u of units) if(u.no>=10) u.hp=50;
  assert.match(cast(pro(1)).player,/^H/);
  battleKind.fromOwner(6);
  assert.match(cast({...pro(1),use:0}).player,/^H/);
});

test('野战只抽一次类别，练习只从勾选中抽，回退普攻，Boss 不受练习影响', t => {
  let roll=0;
  t.mock.method(Math,'random',()=>roll);
  battleKind.fromOwner(1);
  const pro=(id,slot=1,level=10)=>({id,slot,level,use:1,mp:10});
  const o={myNo:0,units:[unit(0),unit(5),{...unit(10),hp:600,maxHp:600}],mp:100,
    proSkills:[pro(6,2),pro(1,4)],magics:[{slot:3,mp:10,field:1,target:9,memo:'攻击'}],pickEnemy:()=>10};
  const counts=()=>{
    const n={};
    for(let i=0;i<100;i++){ roll=i/100; const c=attackMagic(o)??'H'; n[c]=(n[c]??0)+1; }
    return n;
  };
  assert.deepEqual(counts(),{'P|4|A':30,'J|3|A':15,H:55});
  o.training={enabled:true,ids:[6]};
  assert.deepEqual(counts(),{'P|2|A':85,'J|3|A':5,H:10});
  roll=0;
  o.units[2].hp=20;
  assert.equal(attackMagic(o),'P|2|A');
  for(const extra of [{mp:9},{noSplash:true},{proSkills:[pro(6,2,100)]},{training:{enabled:true,ids:[]}}])
    assert.equal(attackMagic({...o,...extra}),null);
  o.units[2].hp=600;
  battleKind.fromOwner(6);
  assert.equal(attackMagic(o),'P|4|A');
});

test('练习校验敌我阵营、排号、控制和危险技能，低熟练度权重更高',t=>{
  battleKind.fromOwner(1);
  let roll=0;
  t.mock.method(Math,'random',()=>roll);
  const cast=(myNo,enemy,...ids)=>attackMagic({myNo,units:[unit(myNo),unit(enemy)],mp:100,magics:[],
    proSkills:ids.map((id,i)=>({id,use:1,slot:i,level:i?90:10,mp:10})),training:{enabled:true,ids},pickEnemy:()=>enemy});
  for(const [id,a,b] of [[6,'F','0'],[9,'18','19'],[7,'15','14'],[68,'14','15'],[37,'1','B']]){
    assert.equal(cast(1,15,id),'P|0|'+a);
    assert.equal(cast(11,0,id),'P|0|'+b);
  }
  for(const id of [11,26,29,40,55,56,57,58,99]) assert.equal(cast(0,10,id),null);
  roll=.60;
  assert.equal(cast(0,10,6,1),'P|0|A');
  roll=.70;
  assert.equal(cast(0,10,6,1),'P|1|A');
});

test('默认策略可切换补气方式，学会换气后低血不消耗气瓶',()=>{
  const me=unit(0), ctx={myNo:0,units:new Map([[0,me],[10,unit(10)]]),mp:0,maxMp:100,
    items:[{slot:8,memo:'气力回复100'}],magics:[],hasBattlePet:false,petSkills:[],first:false,
    proSkills:[{slot:1,id:11,mp:0,use:1,level:1}]};
  const set={method:[],target:[],limit:[30,30]};
  assert.equal(chooseAction(ctx,set).player,'I|8|0');
  set.bloodMp=true;
  assert.equal(chooseAction(ctx,set).player,'P|1|0');
  me.hp=55;
  assert.equal(chooseAction(ctx,set).player,'H|A');
  ctx.proSkills=[];
  assert.equal(chooseAction(ctx,set).player,'I|8|0');
});
