import test from 'node:test';
import assert from 'node:assert/strict';
import builds from '../src/companion/builds.json' with {type:'json'};
globalThis.location = { port:'5280' };
globalThis.window = {};
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k), setItem:(k,v)=>store.set(k,v) };
const { loadCompanionSave } = await import('../src/companion/types.ts');
const { CompanionManager } = await import('../src/companion/manager.ts');

test('四名伙伴性格各异，重读不变，升级接着原顺序加点', () => {
  const team = () => [1,2,3,4].map(i => loadCompanionSave('test','队长',i).personality);
  const first = team();
  assert.equal(new Set(first).size, 4);
  assert.deepEqual(team(), first);
  for (const personality of first) {
    const order = builds[personality];
    assert.equal(order.length,20);
    const sent = [];
    const status = { player:{ level:62, vital:80 }, skillUpPoints:3 };
    const cm = Object.assign(Object.create(CompanionManager.prototype), {
      save:{personality}, comp:{status,skillUp:i=>sent.push(i)}, host:{ownerSession:{status:{player:{level:65}}}},
    });
    for (const pts of [3,3,2,2,1,1,0]) {
      status.skillUpPoints = pts;
      cm.onCompPlayerStatus();
    }
    assert.deepEqual(sent,order.slice(0,3));
  }
});

test('队长刚转生，第二个伙伴仍是131级时不发单独降级指令', () => {
  const calls = [];
  const cm = Object.assign(Object.create(CompanionManager.prototype), {
    comp:{status:{player:{level:131,transmigration:0,ridePetNo:1},skillUpPoints:0}},
    host:{ownerSession:{status:{player:{level:1,transmigration:1}}}},
    requestCompanion:(...args)=>calls.push(args),
  });
  cm.onCompPlayerStatus();
  assert.deepEqual(calls, []);
});

test('伙伴转宠要求在队，队长进入精灵王两格内才发送申请', async () => {
  const party = [], pos = { x: 29, y: 57 }, sent = [];
  let floor = 32020;
  const cm = Object.assign(Object.create(CompanionManager.prototype), {
    online: true, save: { charName: '伙伴' }, comp: { status: { pets: [{ level: 80 }] } },
    host: { ownerSession: { status: { party } }, ownerPos: () => pos, ownerFloor: () => floor },
    requestCompanion: async (action, args) => { sent.push([action, args]); return true; },
  });
  assert.match((await cm.petTrans(0)).msg, /加入队伍/);
  party.push({ name: '伙伴' });
  assert.match((await cm.petTrans(0)).msg, /地下20楼/);
  floor = 32021;
  assert.match((await cm.petTrans(0)).msg, /精灵王/);
  pos.y = 31;
  assert.equal((await cm.petTrans(0)).ok, false);
  assert.deepEqual(sent, []);
  pos.y = 30;
  assert.equal((await cm.petTrans(0)).ok, true);
  assert.deepEqual(sent, [['pettrans', { slot: 0 }]]);
});

test('战斗结算的能力点等退出后分配，重复状态不多发', async () => {
  const { CompanionBrain } = await import('../src/companion/brain.ts');
  const calls = [];
  const status = { player: { level: 57, vital: 31 }, skillUpPoints: 84 };
  const comp = { status, battleOut: () => calls.push('退出'), skillUp: i => calls.push(i) };
  const brain = new CompanionBrain(comp, () => '队长');
  const cm = Object.assign(Object.create(CompanionManager.prototype), {
    save: { personality: 'jolly' }, comp, brain, lastPoints: 0,
  });
  brain.onBattleEnd = () => cm.onCompPlayerStatus();
  brain.onEncounter(1);
  cm.onCompPlayerStatus();
  cm.onCompPlayerStatus();
  assert.deepEqual(calls, []);
  brain.onPlaceSelf();
  for (let n = 83; n >= 0; n--) {
    status.skillUpPoints = n;
    cm.onCompPlayerStatus();
    cm.onCompPlayerStatus();
  }
  assert.deepEqual(calls, ['退出', ...Array.from({ length: 84 }, (_, i) => builds.jolly[(104 + i) % 20])]);
});

test('刚发加点就遇敌，战后点数不变也重试一次', () => {
  const calls = [];
  const comp = { status: { player: { level: 2, vital: 3 }, skillUpPoints: 1 }, skillUp: i => calls.push(i) };
  const cm = Object.assign(Object.create(CompanionManager.prototype), {
    save: { personality: 'jolly' }, comp, lastPoints: 0,
  });
  cm.onCompPlayerStatus();
  cm.onCompPlayerStatus(true);
  cm.onCompPlayerStatus();
  assert.deepEqual(calls, [builds.jolly[2], builds.jolly[2]]);
});

test('职业受限的属性满点后沿性格顺序选择下一项', () => {
  for (const [cls,points,str,tgh,dex,expected] of [
    [1,1,100,60,200,2], [2,2,200,60,60,3], [3,2,200,200,400,0], [3,1,100,60,399,3],
  ]) {
    const calls = [];
    const comp = { status: { prof:{cls}, player:{level:2,vital:60,str,tgh,dex}, skillUpPoints:points }, skillUp:i=>calls.push(i) };
    const cm = Object.assign(Object.create(CompanionManager.prototype), {
      save:{ personality:'jolly' }, comp, lastPoints:0,
    });
    cm.onCompPlayerStatus();
    assert.deepEqual(calls,[expected]);
  }
});

test('140 级主角招募热血伙伴，服务端确认四项后才记定级成功', async () => {
  const player = {level:1, vital:6, str:9, tgh:2, dex:3};
  let accept = false;
  const cm = Object.assign(Object.create(CompanionManager.prototype), {
    save:{personality:'hot'}, comp:{status:{player,skillUpPoints:0}},
    host:{ownerSession:{status:{player:{level:140}}},onChat(){},onChange(){},onQuestRefresh(){}},
    ensureOnline:async()=>true,joinOwnerParty:async()=>true,persist(){},
    requestCompanion:async(action,{level})=>{
      assert.equal(action,'grow'); assert.equal(level,138);
      if (accept) Object.assign(player,{level,vital:129,str:194,tgh:43,dex:65});
      return accept;
    },
  });
  assert.equal(await cm.recruit(),false);
  assert.ok(!cm.save.levelInited);
  accept=true;
  assert.equal(await cm.recruit(),true);
  assert.equal(cm.save.levelInited,true);
});

test('手动保留点数，四套比例可读回，自动加点遵守职业上限',async()=>{
  const {presets,encodePlan,weights,distribute,limits}=await import('../src/companion/training.ts');
  for(const w of Object.values(presets)) {
    assert.deepEqual(weights(encodePlan(w),'hot'),w);
    assert.deepEqual(distribute(100,w,limits(0)),w);
  }
  assert.equal(encodePlan([1,0,0,0]),0);
  assert.equal(encodePlan([-1,101,0,0]),0);
  assert.deepEqual(distribute(431,[0,100,0,0],limits(2)),[231,200,0,0]);
  const sent=[],status={player:{level:2,vital:6,str:9,tgh:2,dex:3},skillUpPoints:3};
  const cm=Object.assign(Object.create(CompanionManager.prototype),{
    save:{personality:'hot'},plan:1,comp:{status,skillUp:i=>sent.push(i)}
  });
  cm.onCompPlayerStatus();
  assert.deepEqual(sent,[]);
  cm.plan=encodePlan([0,0,0,100]);
  cm.onCompPlayerStatus(true);
  assert.deepEqual(sent,[3]);
});

test('觉醒沿用性格，重复通知保留培养方案，四种性格各有回应', async () => {
  const { awakeningStory } = await import('../src/companion/training.ts');
  const cm = Object.assign(Object.create(CompanionManager.prototype), {
    plan: 0, host: { onChange() {} },
  });
  assert.equal(await cm.configureTraining(1), false);
  cm.markAwakened();
  assert.equal(cm.trainingPlan, 2);
  cm.plan = 1;
  cm.markAwakened();
  assert.equal(cm.trainingPlan, 1);
  const lines = ['hot','calm','shy','jolly'].map(p => awakeningStory('赤羽', p));
  assert.equal(new Set(lines).size, 4);
  for (const text of lines) assert.match(text, /赤羽 觉醒了/);
});

test('已招募伙伴改名同步称号并保留原登录名和其他伙伴', () => {
  const ownerUser = 'rename', ownerChar = '队长';
  const load = idx => loadCompanionSave(ownerUser, ownerChar, idx);
  const first = load(1), second = load(2), original = first.charName;
  let title;
  const manager = Object.assign(Object.create(CompanionManager.prototype), {
    def: {idx:1}, save:first, online:true,
    host: {ownerUser, ownerChar, onChange(){}, onQuestRefresh(){}},
    comp: { setOwnTitle(value){ title=value; } }
  });
  manager.rename('小星星');
  assert.equal(title,'小星星');
  assert.equal(load(1).displayName,'小星星');
  assert.equal(load(1).charName,original);
  assert.equal(load(2).displayName,second.displayName);
});

test('四名旧伙伴培养回包超时仍可上线，未同步和手动方案都不花点，拒绝请求仍拦截', async t => {
  const { Session } = await import('../src/net/session.ts');
  const host = {ownerUser:'recall', ownerChar:'队长', ownerSession:{status:{player:{level:2}}},
    onChange(){}, onChat(){}};
  const team = [1,2,3,4].map(i => new CompanionManager(host,i));
  t.mock.method(Session.prototype,'login',async function(url,user) {
    return [{name:team.find(c=>c.save.account===user).save.charName,level:1}];
  });
  t.mock.method(Session.prototype,'charLogin',async function() {
    this.status.player = {level:2,vital:5};
    this.status.skillUpPoints = 3;
  });
  t.mock.method(Session.prototype,'close',()=>{});
  const skill = t.mock.method(Session.prototype,'skillUp',()=>{});
  const calls = team.map(()=>[]);
  team.forEach((cm,i)=>cm.requestCompanion=async (action,args)=>{
    if (action==='train') calls[i].push(args.plan);
    return true;
  });
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>schedule(fn,ms===3000?10:ms));
  assert.deepEqual(await Promise.all(team.map(cm=>cm.ensureOnline())),[true,true,true,true]);
  await new Promise(r=>schedule(r,30));
  assert.deepEqual(calls,team.map(()=>[0,0]));
  for (const cm of team) cm.onCompPlayerStatus(true);
  assert.equal(skill.mock.callCount(),0);
  team[0].session.events.onBattle('TRAIN|1|1|1');
  assert.equal(team[0].trainingPlan,1);
  assert.equal(skill.mock.callCount(),0);
  team[1].session.events.onBattle('TRAIN|1|0|1');
  assert.equal(skill.mock.callCount(),1);
  assert.equal(await team[0].train(2),false);
  assert.deepEqual(calls[0],[0,0,2]);
  const blocked = new CompanionManager(host,1);
  blocked.requestCompanion = async action=>action!=='train';
  assert.equal(await blocked.ensureOnline(),false);
});
