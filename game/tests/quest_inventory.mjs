import assert from 'node:assert/strict';
import test from 'node:test';
import { QuestHistory } from '../src/ui/quest_history.ts';
import { teamInventory, observeItems } from '../src/ui/quest_inventory.ts';
import { retrieve } from '../src/ui/quest_items_auto.ts';
globalThis.window = {};
const { QuestPanel, QUESTS } = await import('../src/ui/quest.ts');
const item = (name, pile = 1, memo = '') => ({ name, pile, memo });
const bag = (...items) => [...Array(9).fill(null), ...items];
function panel(self, mates, now, end) {
  const flags = ns => ns.reduce((a,n) => { a[n>>5] |= 1 << (n&31); return a; }, []);
  return Object.assign(Object.create(QuestPanel.prototype), {
    status: { player: { level: 100 }, pets: [], items: self },
    rate: () => null, history: new QuestHistory(), areaOpen: new Map(), now: flags(now), end: flags(end), got: true,
    partyItems: () => mates.flat(), companionHolding: () => '', companionInfo: () => null,
    currentFloor: () => 31907, currentPos: () => ({x:30,y:25}), seen: () => false,
  });
}

test('采石场：伙伴带钥匙、心性之镜、真实之眼，守门、遇敌与交物分别取回', () => {
  const mates = [bag(item('采石场的钥匙')), bag(item('心性之镜')), bag(), bag(item('库伊的闪亮护身符'))];
  const p = panel([], mates, [54,69], [4,30]);
  p.trackedFor = ''; p.trackedId = 'lj29';
  assert.deepEqual([...p.supplies(31903,39,4)], [['采石场的钥匙',1]]);
  assert.deepEqual([...p.supplies(31907,30,25,undefined,true)], [['心性之镜',1]]);
  mates[2].push(item('真实之眼'));
  assert.equal(p.debugTracked().step.where.floor,31909);
  assert.deepEqual([...p.supplies(31909,10,8)], [['真实之眼',1]]);
  assert.equal(p.debugStates().length, QUESTS.length);
  mates.pop(); mates.pop();
  assert.equal(p.debugTracked().step.where.floor,31907);
});

test('真知之间交眼后，伙伴的备用眼不应把队伍带出精灵之间', () => {
  const spare = bag(item('真实之眼'));
  const p = panel(bag(item('心性之镜')), [spare], [29,54], [4,30]);
  p.trackedFor = ''; p.trackedId = 'lj29';
  const target = floor => {
    p.currentFloor = () => floor;
    return p.debugTracked().step.where;
  };
  assert.equal(target(31909).who, '哈恩的使者');
  assert.deepEqual(target(31910), {floor:31910, x:8, y:9, who:'精灵的使者'});
  assert.deepEqual(target(31911), {floor:31911, x:10, y:6, who:'精灵之木'});
  assert.equal(p.supplies(31911,10,6).has('真实之眼'), false);
  spare.pop();
  assert.equal(target(31911).who, '精灵之木');
  p.end[0] |= 1 << 29;
  assert.equal(target(31911).who, '库伊老爷爷');
});

test('玄黄洞窟导航不卸岚歌的风之竖琴，有同名备用琴时只取背包里的', async () => {
  const name = '风的竖琴 [风]';
  const owner = { items: bag(), drop: assert.fail };
  const mate = { name: '岚歌', items: bag(), ready: () => true, take: assert.fail };
  const worn = mate.items[3] = item(name);
  const need = panel(owner.items, [mate.items], [42], [4,41]).supplies(11214,41,36,'twind');
  assert.equal(need.get(name), 1);
  assert.match(await retrieve(need, owner, [mate], () => true), /岚歌.*手动取回/);
  const spare = item(name);
  const other = { items: bag(spare), ready: () => true, async take(i) {
    assert.equal(i, 9);
    owner.items.push(this.items[i]);
    this.items[i] = null;
    return {ok:true};
  }};
  assert.equal(await retrieve(need, owner, [mate, other], () => true), '');
  assert.equal(owner.items[9], spare);
  assert.equal(mate.items[3], worn);
});

test('主角与四个伙伴的堆叠数量合计，逐格取回并保留无关物品', async () => {
  const name = '仪的玉';
  const owner = {items:bag(item(name,3)),drop:assert.fail};
  const mates = Array.from({length:4}, () => ({
    items:bag(item('寄存物'),item(name,3)),ready:()=>true,
    async take(i){owner.items.push(this.items[i]);this.items[i]=null;return {ok:true};}
  }));
  const p = panel(owner.items, mates.map(m=>m.items), [4], []);
  const need = p.supplies(10204,14,6);
  assert.equal(need.get(name),15);
  assert.equal(await retrieve(need,owner,mates,()=>true),'');
  assert.equal(teamInventory(owner.items).count(name),15);
  assert.ok(mates.every(m=>m.items[9].name==='寄存物'));
  assert.equal(await retrieve(need,owner,mates,()=>true),'');
});

test('任务查询保留不同说明，不改主角装备判断，所有任务都能读共享背包', () => {
  const p = panel([], [bag(item('哈恩的壶',1,'水满'),item('火难的戒指'))], [35], [4]);
  const c=p.ctx();
  assert.deepEqual(c.memo('哈恩的壶'),['水满']);
  assert.ok(c.has('火难的戒指') && !c.equipped('火难的戒指'));
  for(const q of QUESTS) {
    const expected = q.state(c);
    observeItems(c, view => assert.deepEqual(q.state(view),expected,q.id));
  }
});

test('满包没有可清理物品、战斗、取回失败时不继续交易', async () => {
  const owner={items:Array(54).fill(item('任务证明')),drop:assert.fail};
  const mate={name:'青川',items:bag(item('真实之眼')),ready:()=>true,take:assert.fail};
  const need=new Map([['真实之眼',1]]);
  assert.match(await retrieve(need,owner,[mate],()=>true),/背包已满/);
  owner.items[10]=null;
  assert.match(await retrieve(need,owner,[mate],()=>false),/变化/);
  mate.take=async()=>({ok:false,msg:'伙伴忙'});
  assert.equal(await retrieve(need,owner,[mate],()=>true),'伙伴忙');
});

test('五件矿石分开放、萨顿三件传家宝分开拿，只取本次交付所需', async () => {
  const gear=['萨顿家的衣服','萨顿家的斧头','萨顿家的头盔'];
  const p=panel([],gear.map(n=>bag(item(n))),[13],[]);
  assert.deepEqual(p.supplies(1112,16,15), new Map(gear.map(n=>[n,1])));
  const name='超特级矿石';
  const owner={items:bag(item(name,2)), drop:assert.fail};
  const mates=[2,1,1].map(n=>({items:bag(item(name,n)),ready:()=>true,
    async take(i){owner.items.push(this.items[i]);this.items[i]=null;return {ok:true};}}));
  const c=teamInventory([...owner.items,...mates.flatMap(b=>b.items)]);
  const need=observeItems(c,v=>v.count(name));
  assert.equal(need.get(name),5);
  assert.equal(await retrieve(need,owner,mates,()=>true),'');
  assert.equal(teamInventory(owner.items).count(name),5);
  assert.ok(mates[2].items[9]);
});

test('矿山 1～3 楼无导航坐标的特殊遇敌也能取回巴巴洛的许可证', () => {
  const name='巴巴洛的许可证';
  const p=panel([], [bag(item(name))],[27],[4]);
  p.trackedFor=''; p.trackedId='lj27';
  for(const f of [31801,31802,31803]) assert.equal(p.supplies(f,25,25,undefined,true).get(name),1);
  assert.equal(p.supplies(31805,25,25,undefined,true).size,0);
});

test('五兄弟：结晶不等于接了31号，先接挑战，再找传送员，战胜后才指向领奖区', () => {
  const p = panel([], [bag(item('智慧的结晶'))], [], [28]);
  let floor = 31705, x = 25, y = 4;
  p.currentFloor = () => floor;
  p.currentPos = () => ({x,y});
  const state = () => p.debugStates().find(q => q.id === 'lj28');
  const target = () => {
    const {floor,x,y} = state().step.where;
    return [floor,x,y];
  };
  assert.deepEqual(target(), [31705,25,21]);
  assert.equal(p.supplies(31705,25,21,'lj28').get('智慧的结晶'), 1);
  p.now[0] = 1 << 31;
  assert.deepEqual(target(), [31705,25,8]);
  floor = 31706; y = 75;
  assert.deepEqual(target(), [31706,15,63]);
  y = 16;
  for (x of [5,25,35,45]) assert.deepEqual(target(), [31705,25,8]);
  x = 15;
  assert.match(state().step.text, /15，60/);
  assert.deepEqual(target(), [31706,26,4]);
  y = 5;
  assert.match(state().step.text, /五选一/);
  assert.deepEqual(target(), [31706,26,4]);
  p.partyItems = () => [];
  assert.deepEqual(target(), [31705,25,21]);
  p.end[0] |= 1 << 31;
  assert.equal(state().kind, 'done');
});

test('看板不放签到入口，手册保留签到、跨天恢复与旧奖励', t => {
  const p = panel([], [], [], []);
  p.box = {hidden:true};
  p.updateTracker = () => {};
  p.trackedFor = '';
  p.tipOpen = new Set();
  p.floorName = () => '萨姆吉尔村';
  let target;
  p.onGuide = (...args) => { target = args; };
  const node = () => ({ children:[], classList:{add(){}}, setAttribute(){},
    append(...items){ this.children.push(...items); } });
  const previous = globalThis.document;
  globalThis.document = {createElement:node};
  t.after(() => { globalThis.document = previous; });
  p.stepCard = node;
  p.list = {scrollTop:0};
  let repeat;
  for (const mask of [0,1,2,4,7,0]) {
    p.list.scrollTop = 123;
    if (!mask) p.dailyDate = p.chinaDay()-1;
    p.setFlags([], [], 0, mask, 0, [], 2+(3<<10)+(4<<20), 0, 120);
    assert.equal(p.list.scrollTop, mask ? 123 : 0);
    p.trackedId = mask ? 'gear-bank' : 'checkin';
    assert.equal(p.tracked, null);
    const list = node();
    p.renderBody(list);
    assert.ok(!list.children.some(n => n.className === 'qcard qcheckin'));
    const count = list.children.find(n => n.children[0]?.textContent === '可重复').children.length;
    repeat ??= count;
    assert.equal(count, repeat);
    assert.equal(list.children[0].textContent, '主线');
    const manual = p.checkinCard();
    assert.ok(manual.children.some(n => n.textContent?.includes('当前积分 120')));
    assert.ok(manual.children.some(n => n.textContent?.includes('星光2件、月光3件、白虎4件')));
    const row = manual.children[0];
    assert.equal(row.children.length, mask ? 1 : 2);
    if (mask) continue;
    assert.deepEqual(row.children.map(n=>n.textContent), ['每日签到','前往']);
    assert.equal(row.children[0].children[0].textContent, '萨姆吉尔村（110,28）');
    target = null;
    row.children[1].onclick();
    assert.deepEqual(target.slice(0,3),[1000,110,28]);
  }
});

test('接取、追踪与建议等级分开，未解锁条目说明原因', () => {
  const p = panel(bag(item('不可思议的贝壳')), [], [69], [4,42]);
  const state = id => p.debugStates().find(r => r.id === id);
  p.status.player.level = 78;
  for (const id of ['ls45','lsyao','ly151','lholy']) assert.equal(state(id).kind,'todo');
  for (const id of ['lb63','ld81','tjob','ln58','ln59','ln60']) assert.equal(state(id).kind,'locked');
  for (const s of p.debugStates()) if (s.kind === 'locked' && s.id !== 'm170claim') assert.ok(s.step.text,s.id);
  p.status.player.level = 80;
  assert.equal(state('lb63').kind,'todo');
  assert.equal(state('tjob').kind,'todo');
  p.trackedId = 'lb63'; p.trackedFor = '';
  assert.equal(p.debugTracked().qid,'lb63');
  assert.equal(state('ld81').kind,'locked');
  p.status.player.level = 81;
  assert.equal(state('ld81').kind,'todo');
  const young = panel([],[],[],[]);
  young.status.player.level = 29;
  assert.equal(young.debugStates().find(r => r.id === 'l44').kind,'locked');
  young.status.player.level = 30;
  assert.match(young.debugStates().find(r => r.id === 'l44').step.text,/入场卷 A/);
});

test('救孙女与五块勾玉独立跟踪，普通勾玉不算，五种收齐后才提示换首饰', () => {
  const name = '萨姆吉尔的勾玉';
  const items = bag(item('勾玉'),item('不可思议的贝壳'));
  const state = p => p.debugStates().find(r => r.id === 'lbJade');
  assert.equal(state(panel(items,[],[],[])).kind,'locked');
  const p = panel(items,[],[63],[]);
  for (let i = 0; i < 5; i++) {
    assert.ok(state(p).step.text.includes(`领第${i + 1}块勾玉`));
    assert.match(state(p).step.tip,/不消耗背包物品/);
    assert.equal(state(p).step.where.floor,5501);
    items.push(item(name,1,'萨姆吉尔首饰的第'+'一二叁四五'[i]+'块勾玉'));
  }
  assert.match(state(p).step.text,/5\/5/);
  assert.ok(!p.supplies(5511,17,12,'lb63').has(name));
  const ended = panel(items,[],[],[63]);
  assert.equal(ended.debugStates().find(r => r.id === 'lb63').kind,'done');
  assert.equal(state(ended).step.where.floor,1013);
  assert.equal(ended.supplies(1013,14,16,'lbJade').get(name),5);
  items.pop();
  assert.match(state(ended).step.text,/单交只换祝福/);
  assert.equal(state(panel(bag(item('萨姆吉尔的首饰')),[],[],[63])).kind,'done');
});

test('六转家书支线先取书再换鸟宠，结标后不虚报已领取', () => {
  const items = bag(item('家书'));
  const p = panel(items,[],[185],[184]);
  p.status.player.transmigration = 6;
  const bird = () => p.debugStates().find(r => r.id === 'lrBird');
  assert.equal(bird().step.where.floor,8127);
  items.push(item('研究书第五章'));
  assert.equal(bird().step.where.floor,7521);
  assert.match(panel([],[],[],[185]).debugStates().find(r => r.id === 'lrBird').reward,/没有单独记录/);
});

test('盖洛比永久记录在面板显示已完成，迪克补缺，尊尼取齐三件', () => {
  const p = panel(bag(), [bag(item('治愈之水'), item('奇宝的肉', 4, '耐久力40前後回复'))], [], [4]);
  p.habitats = 2;
  const state = id => p.debugStates().find(r => r.id === id);
  assert.equal(state('lsgai').kind, 'done');
  assert.equal(state('lsyao').step.where.floor, 1400);
  assert.match(state('lsyao').step.text, /格尔顿的肉、奇宝的肉/);
  p.status.items.push(item('格尔顿的肉', 1, '耐久力105前後回复'));
  assert.equal(state('lsyao').step.where.floor, 1400);
  p.status.items.push(item('奇宝的肉', 1, '耐久力15前後回复'));
  assert.equal(state('lsyao').step.where.floor, 6000);
  assert.deepEqual(Object.fromEntries(p.supplies(6000,62,53)), { 治愈之水:1, 格尔顿的肉:1, 奇宝的肉:1 });
});

test('就职三公会分开追踪，接试炼后以服务端进度为准', () => {
  const p = panel(bag(), [], [], [4]);
  p.trackedFor = "";
  for (const [floor,x,y,who] of [[8216,28,23,'拉斐尔'],[8217,17,14,'奈尔秋'],[8218,17,21,'萨哈克']]) {
    p.trackedId = 'tjob:' + floor;
    assert.deepEqual(p.debugTracked().step.where, {floor,x,y,who});
    assert.equal(p.debugTracked().qid, 'tjob');
  }
  p.now[145 >> 5] = 1 << (145 & 31);
  assert.match(p.debugTracked().step.text, /人龙/);
  p.now = [];
  p.end[147 >> 5] = 1 << (147 & 31);
  p.trackedId = "tjob:8217";
  assert.equal(p.debugTracked().step.where.who, "可叶");
  p.end[4] |= 7 << 17;
  assert.equal(p.debugTracked().step.where.who, "可叶");
  assert.equal(p.debugTracked().step.where.floor, 8217);
});

test('白狼捉迷藏只按收到的信物计数，重新追踪仍能到下一站', () => {
  for (const [k, name, x, y] of [[0,'',37,21],[1,'信物一',28,9],[2,'信物二',29,29],[3,'信物叁',25,19],[4,'信物四',15,20],[5,'白狼信物叁',0,0]]) {
    const p = panel(bag(item('白狼信物一'), item('白狼信物二'), ...(name ? [item(name)] : [])), [], [145], [4]);
    p.trackedId = 'tjob:8216'; p.trackedFor = '';
    const step = p.debugTracked().step;
    if (k === 5) assert.match(step.text, /熊皮/);
    else {
      assert.deepEqual(step.where, {floor:8219,x,y,who:'勇士试炼者'});
      assert.ok(step.text.includes(k+'/5'));
    }
  }
});

test('沿途均级决定指引和警色，Boss 等级随职业分支单列', () => {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({}) };
  try {
    const labels = (id, event) => {
      const p = panel([], [], [event], [4]);
      p.status.player.level = 80;
      const spans = [];
      p.appendLevels({append: s => spans.push(s)}, QUESTS.find(q => q.id === id));
      assert.doesNotMatch(spans.at(-1).className, /warn/);
      return spans.map(s => s.textContent);
    };
    assert.deepEqual(labels('tjob',145), ['沿途平均 80 级','Boss 最高 80 级']);
    assert.deepEqual(labels('tjob',146), ['沿途平均 80 级','Boss 最高 100 级']);
    assert.deepEqual(labels('tjob',147), ['沿途平均 80 级']);
    assert.deepEqual(labels('tearth',145), ['沿途平均 59 级','Boss 最高 73 级']);
    assert.deepEqual(labels('lr191',145), ['参考 140 级','Boss 最高 300 级']);
    const p = panel([],[],[146],[4]);
    assert.equal(p.debugStates().find(r => r.id === 'tjob').lv,80);
  } finally { globalThis.document = prev; }
});

test('白狼匕首先找熔炉旁试炼者，传送后再打雷玛特', () => {
  const p = panel(bag(...['白狼信物一','白狼信物二','白狼信物叁','匕首'].map(n => item(n))), [], [145], [4]);
  p.trackedId = 'tjob:8216'; p.trackedFor = '';
  p.currentFloor = () => 8219;
  p.currentPos = () => ({x:66,y:90});
  assert.deepEqual(p.debugTracked().step.where,{floor:8219,x:65,y:90,who:'勇士试炼者'});
  p.currentPos = () => ({x:9,y:84});
  assert.deepEqual(p.debugTracked().step.where,{floor:8219,x:40,y:74,who:'勇士试炼者'});
});

test('四圣石总追踪从桥边切换到两封公文，按进度带到驻地、领宠和免材料交付', () => {
  const stones = ['岳之圣石','涛之圣石','岚之圣石','炎之圣石'];
  function check(now, end, names, pets, dest, text) {
    const p = panel(bag(),[bag(...names.map(n=>item(n)))],[64,...now],[63,...end]);
    p.status.pets = pets.map(([petId,name,level])=>({petId,name,level}));
    p.trackedFor = ''; p.trackedId = 'lb64';
    const s = p.debugTracked().step;
    assert.deepEqual(s.where && [s.where.floor,s.where.x,s.where.y],dest,s.text);
    assert.match(s.text,text);
    return p;
  }
  const docs = ['给米兰达队长的公文','给爱丽儿队长的公文'];
  check([],[],[],[],[500,438,407],/接取公文/);
  check([65],[],[],[],[500,306,316],/米兰达/);
  check([65],[],docs.slice(0,1),[],[500,184,373],/爱丽儿/);
  const pass = check([65],[],docs,[],[500,438,407],/换通行证/);
  assert.deepEqual([...pass.supplies(500,438,407,'lb64').keys()].sort(),docs.sort());
  check([],[65],[],[],[5532,31,13],/泰坦队长/);
  check([66],[65],[],[],[5532,28,8],/领鲁乌/);
  check([55],[65,66],[],[[720,'鲁乌',10]],[5532,31,13],/交泰坦队长/);
  check([55],[65,66],[],[[720,'鲁乌',30]],[5532,31,13],/交泰坦队长/);
  const e = [65,66,55], a = stones.slice(0,1);
  check([67],e,a,[],[5538,7,9],/领迪欧/);
  const tide = check([56],[...e,67],[...a,'采伐许可证'],[[719,'迪欧',30]],[5537,4,5],/交米兰达/);
  assert.ok(!tide.supplies(5537,4,5,'lb64').has('采伐许可证'));
  check([68],e,a,[],[5533,38,41],/领加美/);
  check([56],[...e,67,18],a,[[719,'迪欧',30]],[5537,4,5],/交米兰达/);
  check([57],[...e,68],a,[[721,'爱丽儿队的加美',33]],[5535,4,7],/交爱丽儿/);
  const done = [...e,56,57], three = stones.slice(0,3);
  check([],done,three,[],[5511,17,12],/龙王/);
  check([],done,[...three,'龙王的守护'],[],[5532,30,32],/埋/);
  check([],done,[...three,'埋龙王守护的钥匙'],[],[5541,44,7],/考古家/);
  const final = check([],done,stones,[],[5530,28,8],/四块圣石/);
  assert.deepEqual([...final.supplies(5530,28,8,'lb64').keys()].sort(),stones.sort());
});

test('萨姆吉尔发完第一封移位，重启后回出生点，追踪和取物推演互不干扰', () => {
  const items = bag();
  const p = panel(items,[],[64,65],[63]);
  p.trackedFor = ''; p.trackedId = 'lb65';
  p.currentFloor = () => 500;
  p.currentPos = () => ({x:303,y:316});
  p.seen = () => true;
  const dest = () => { const w=p.debugTracked().step.where; return [w.x,w.y]; };
  assert.deepEqual(dest(),[306,316]);
  items.push(item('给米兰达队长的公文'));
  p.seen = () => false;
  assert.deepEqual(dest(),[184,373]);
  assert.equal(p.supplies(500,184,373,'lb65').get('给米兰达队长的公文'),1);
  assert.deepEqual(dest(),[184,373]);
  p.currentPos = () => ({x:184,y:372});
  assert.deepEqual(dest(),[306,316]);
  p.currentPos = () => ({x:305,y:316});
  p.seen = () => true;
  assert.deepEqual(dest(),[306,316]);
  items.push(item('给爱丽儿队长的公文'));
  assert.deepEqual(dest(),[438,407]);
});

test('四圣石找萨姆吉尔覆盖 7 处落点完整闭环、精确视野防串扰且点前往即时轮换', t => {
  const items = bag();
  const p = panel(items, [], [64, 65], [63]);
  p.trackedFor = ''; p.trackedId = 'lb64';
  p.currentFloor = () => 500;
  p.seen = () => false;
  const step = () => p.debugTracked().step;
  const xy = () => [step().where.x, step().where.y];

  // 第一封：7 个服务端真实坐标完整轮换并闭环
  const firstOrder = [[306,316],[184,373],[184,394],[156,373],[218,297],[228,293],[163,373]];
  p.currentPos = () => ({ x: 438, y: 407 });
  for (let i = 0; i < firstOrder.length; i++) {
    assert.deepEqual(xy(), firstOrder[i]);
    assert.match(step().text, new RegExp(`${i + 1}/7 · ${firstOrder[i][0]},${firstOrder[i][1]}`));
    p.currentPos = () => ({ x: firstOrder[i][0], y: firstOrder[i][1] + 1 });
    assert.deepEqual(xy(), firstOrder[(i + 1) % firstOrder.length]);
  }

  // 相邻落点 (156,373) 与 (163,373) 视野不串扰：人在 (156,373) 但萨姆吉尔在 (163,373) 时直接锁定 (163,373)
  p.currentPos = () => ({ x: 155, y: 374 });
  p.seen = (name, spot) => name === '萨姆吉尔' && spot?.x === 163 && spot?.y === 373;
  assert.deepEqual(xy(), [163, 373]);

  // 出生点 borncenter=306,316,1,1 偏移 1 格（如 306,317）也能识别并锁定 (306,316)
  p.currentPos = () => ({ x: 306, y: 317 });
  p.seen = (name, spot) => name === '萨姆吉尔' && spot?.x === 306 && spot?.y === 317;
  assert.deepEqual(xy(), [306, 316]);

  // 第二封：先查 (184,373) 和 (306,316)，再查其余 5 点并完整闭环回到 (184,373)
  items.push(item('给米兰达队长的公文'));
  p.seen = () => false;
  const secondOrder = [[184,373],[306,316],[184,394],[156,373],[218,297],[228,293],[163,373]];
  p.currentPos = () => ({ x: 438, y: 407 });
  for (let i = 0; i < secondOrder.length; i++) {
    assert.deepEqual(xy(), secondOrder[i]);
    p.currentPos = () => ({ x: secondOrder[i][0] - 1, y: secondOrder[i][1] });
    assert.deepEqual(xy(), secondOrder[(i + 1) % secondOrder.length]);
  }

  // 点击前往即时轮换：按钮持有旧坐标 (184,373)，玩家到达 (183,373) 后立刻点前往，应直接导航去下一处 (306,316)
  const node = () => ({ children: [], classList: { add() {} }, setAttribute() {}, append(...chs) { this.children.push(...chs); } });
  const previous = globalThis.document;
  globalThis.document = { createElement: node };
  t.after(() => { globalThis.document = previous; });
  const fresh = panel(bag(item('给米兰达队长的公文')), [], [64, 65], [63]);
  Object.assign(fresh, { trackedFor: '', trackedId: 'lb64', currentFloor: () => 500, currentPos: () => ({ x: 438, y: 407 }), seen: () => false, floorName: String, updateTracker() {}, box: { hidden: true } });
  const initialStep = fresh.debugTracked().step;
  assert.deepEqual([initialStep.where.x, initialStep.where.y], [184, 373]);
  const row = node();
  const calls = [];
  fresh.onGuide = (fl, x, y, label, id) => calls.push({ fl, x, y, label, id });
  fresh.appendGuide(row, initialStep, true, 'lb64');
  // 玩家已到达 (184,373) 旁且未见萨姆吉尔，不等定时器直接再点前往
  fresh.currentPos = () => ({ x: 183, y: 373 });
  row.children[0].onclick();
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].fl, calls[0].x, calls[0].y, calls[0].id], [500, 306, 316, 'lb64']);
});

test('伊甸寻根：有证明书先去飞龙洞，主角带任一指定飞龙才回训练师', () => {
  const p = panel(bag(item('捕捉飞龙证明书')), [], [], [4]);
  p.trackedFor = ''; p.trackedId = 'ld81';
  p.currentFloor = () => 5540;
  const target = () => p.debugTracked().step.where;
  assert.deepEqual(target(), { floor: 30701, x: 14, y: 12, who: '飞龙洞一层遇敌区' });
  for (const petId of [271, 272, 273, 274]) {
    p.status.pets = [{ petId, name: '飞龙', freeName: '小白', level: 1 }];
    assert.equal(target().floor, 5578);
  }
  p.status.pets = [{ name: '加宝格恩', level: 80 }];
  assert.equal(target().floor, 5578);
  p.status.pets = [{ name: '金布伊', freeName: '加宝格恩', level: 80 }];
  assert.equal(target().floor, 30701);
});

test('动物园保持追踪，无需携带玛蕾菲雅，主角宠转后接回拉斯基', () => {
  const p = panel(bag(item('不可思议的贝壳')), [], [82], [4,39,40,42,46,69,70,81]);
  p.trackedId = 'ld82'; p.trackedFor = '';
  p.status.player.level = 119;
  p.status.pets = [{name:'雷尔胖',level:1}, {name:'波波顿',level:1}, {name:'摩娜西普',level:118}];
  p.currentFloor = () => 7000;
  const step = () => {
    const r = p.debugTracked();
    assert.equal(r.qid, 'ld82');
    return r.step;
  };
  assert.equal(step().where.floor, 32010);
  p.currentFloor = () => 32011;
  assert.equal(step().where.floor, 32020);
  p.currentFloor = () => 32021;
  assert.equal(step().where.who, '精灵王');
  p.now[2] |= 1 << 7;
  assert.deepEqual(step().where, {floor:7000,x:83,y:37,who:'里拉拉'});
  p.now[2] |= 1 << 19;
  assert.equal(step().where.who, '园丁伯特');
  p.status.pets.push({name:'动物园养的拉斯基',petId:854,level:1});
  assert.equal(step().where.who, '沙利斯园长');
});

test('动物园缺少宠转前置时按任务进度切换，前置物品按原追踪任务取回', () => {
  const p = panel([], [bag(item('黑玉'))], [69,82], [4,81]);
  p.trackedFor = ''; p.trackedId = 'ld82';
  p.currentFloor = () => 7000;
  p.status.pets = [{name:'雷尔胖',level:1}, {name:'波波顿',level:1}];
  const next = () => p.debugTracked().step.where;
  assert.equal(next().who, '新藏（蛙洞地下 2 楼）');
  assert.deepEqual([...p.supplies(30602,47,23,'ld82')], [['黑玉',1]]);
  p.end[2] |= (1<<5) | (1<<6);
  assert.equal(next().floor,3413);
  for (const id of [39,40,42,46]) {
    assert.ok(next());
    p.end[1] |= 1 << (id - 32);
  }
  assert.match(p.debugTracked().step.text, /准备一只 80/);
  p.status.pets.push({name:'乌力',level:80});
  assert.equal(next().floor,32010);
});

test('地图导航保留前往按钮皮肤和追踪目标', () => {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ className: '' }) };
  try {
    const p = panel([], [], [], []);
    const buttons = [];
    const row = { append: b => buttons.push(b) };
    const calls = [];
    p.floorName = () => '伊甸园';
    p.onGuide = (floor,x,y,label,id) => calls.push([floor,x,y,id]);
    for (const compact of [true,false]) {
      p.appendGuide(row, {where:{floor:7000,x:83,y:37,who:'里拉拉'}}, compact, 'ld82');
      const [map] = buttons.splice(0);
      assert.equal(map.className,compact ? '' : 'noskin');
      map.onclick();
    }
    assert.deepEqual(calls,[[7000,83,37,'ld82'],[7000,83,37,'ld82']]);
  } finally { globalThis.document = prev; }
});

test('卡罗的回忆凑齐咒语后从试炼洞窟用结晶，落地再进伊塔工作室', () => {
  const p = panel(bag(item('神圣驱魔咒语')), [bag(item('精神结晶'))], [112], [4,81]);
  const step = floor => {
    p.currentFloor = () => floor;
    return p.debugStates().find(q => q.id === 'lf112').step;
  };
  for (const floor of [60308, 60311, 7351]) {
    assert.equal(step(floor).useCrystal, true);
    assert.equal(step(floor).where, undefined);
  }
  p.partyItems = () => [];
  assert.equal(step(60308).useCrystal, undefined);
  assert.deepEqual(step(7352).where, { floor: 7352, x: 86, y: 36, who: '伊塔工作室门口（蒙达山）' });
  assert.equal(step(60312).where.who, '萨登');
  assert.equal(step(60343).where.who, '卡罗');
});

test('卡罗旧存档丢失两件道具时，不从试炼洞窟寻路到蒙达山', () => {
  const p = panel(bag(), [], [112], [4,81]);
  p.currentFloor = () => 60308;
  const step = p.debugStates().find(q => q.id === 'lf112').step;
  assert.match(step.text, /缺少精神结晶/);
  assert.equal(step.where, undefined);
});

test('火灵祭按缺肉楼层带路，在对应楼层提示遇敌，火把熄灭回祭坛', async () => {
  const { meatToDrop } = await import('../src/ui/ai_setting.ts');
  const torch = item('圣火火把',1,'燃烧着圣火的火把');
  const mates = [bag(torch)];
  const p = panel([],mates,[110],[4,81]);
  p.trackedFor = ''; p.trackedId = 'lf110';
  let floor = 7302;
  p.currentFloor = () => floor;
  const step = () => p.debugTracked().step;
  const names = ['火山拉斯基','火山瑞德宝','火山耶普鲁','火山贝洛波波'];
  for (const [i,name] of names.entries()) {
    const w = step().where;
    assert.equal(w.floor,60338+i);
    assert.ok(step().text.includes(name));
    floor = w.floor;
    assert.match(step().text,/原地遇敌/);
    assert.deepEqual([...p.supplies(floor,w.x,w.y,undefined,true)], [['圣火火把',1]]);
    torch.memo='已经熄灭的火把';
    assert.equal(step().where.who,'拉法特');
    torch.memo='燃烧着圣火的火把';
    mates[0].push({...item(name+'的肉'),slot:10+i,gfx:24042});
  }
  assert.deepEqual(meatToDrop(mates[0]),[]);
  assert.equal(step().where.who,'拉法特');
  mates[0][9]=null;
  assert.equal(step().where.who,'德夫');
});

test('寻找王子保留裘恩斯的信，出门补血后能再进房，王宫领奖优先于交信', () => {
  const p = panel(bag(item('裘恩斯的信')), [], [114], [4,81,112,113]);
  p.trackedFor = ''; p.trackedId = 'lf114';
  for (const [floor, target] of [[7000,7000],[7020,7020],[7011,7000],[7000,7000],[7020,7020],[7411,7411]]) {
    p.currentFloor = () => floor;
    const w = p.debugTracked().step.where;
    assert.equal(w.floor,target);
    assert.equal(w.who, target === 7000 ? '守卫比凯' : '福列克斯');
  }
  p.status.items = [];
  assert.equal(p.debugTracked().step.where.floor,7411);
  p.currentFloor = () => 7000;
  assert.equal(p.debugTracked().step.where.who,'布列克');
});

test('尼克斯的恋爱两条线逐项找材料，再回各自的收件人',()=>{
  for (const [stage,x] of [[93,55],[95,83]]) {
    const items=bag(item('花贝项链制作元件表'));
    const p=panel(items,[],[stage],[81,92]);
    p.trackedFor=''; p.trackedId='ld92';
    for (const [name,floor] of [['千年花',300],['草的蔓',1009],['柔软的黏土',1009],['圣兽之鳞',31203]]) {
      const step=p.debugTracked().step;
      assert.ok(step.text.includes(name),step.text);
      assert.equal(step.where.floor,floor);
      items.push(item(name));
    }
    assert.equal(p.debugTracked().step.where.x,x);
  }
});

test('巴克两间战后仓库再次对话领宠，带升级过的莫拉司去还给克拉肯',()=>{
  for(const [room,now,end] of [[60212,[88],[81]],[60210,[],[81,88]]]){
    let floor=room;
    const p=panel(bag(item('不可思议的贝壳')),[],now,end);
    p.currentFloor=()=>floor;
    p.trackedFor=''; p.trackedId='ld88';
    const step=()=>p.debugTracked().step;
    assert.deepEqual([step().where.floor,step().where.x,step().where.y],[room,7,11]);
    p.status.pets=Array(5).fill({name:'乌力',level:1});
    assert.match(step().text,/空宠位/);
    p.now[2]|=1<<(89-64);
    assert.match(step().text,/已领过/);
    p.status.pets=[{name:'莫拉司',petId:908,level:5}];
    assert.equal(step().where.floor,7200);
    floor=60201; assert.equal(step().where.floor,60207);
    floor=60213; assert.equal(step().where.who,'水怪克拉肯');
  }
});

test('借铲后追踪条和任务列表的前往都改去白萝卜，伙伴持铲时先取回', () => {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({}) };
  try {
    const mate = bag();
    const p = panel(bag(item('不可思议的贝壳')), [mate], [71,82,83], [4,81]);
    p.trackedId = 'ld82'; p.trackedFor = '';
    p.status.pets = [{name:'雷尔胖',level:1},{name:'波波顿',level:1}];
    p.currentFloor = () => 7000;
    p.floorName = () => '伊甸园';
    assert.equal(p.debugTracked().step.where.who,'园丁伯特');
    mate.push(item('可以挖萝卜的铲子',1,'好用的铲子'));
    p.status.items.push(item('普通的红萝卜'));
    const calls = [];
    p.onGuide = (f,x,y,label,id) => calls.push([f,x,y,id]);
    for (const compact of [true,false]) {
      const step = compact ? p.debugTracked().step : p.debugStates().find(r => r.id === 'ld82').step;
      p.appendGuide({append: b => b.onclick()},step,compact,'ld82');
    }
    assert.deepEqual(calls,[[7000,176,73,'ld82'],[7000,176,73,'ld82']]);
    assert.equal(p.supplies(7000,176,73,'ld82').get('可以挖萝卜的铲子'),1);
    p.status.items.push(item('上等白萝卜'));
    assert.equal(p.debugTracked().step.where,undefined);
    mate.push(p.status.items.splice(10,1)[0]);
    assert.equal(p.debugTracked().step.where.who,'里拉拉');
    assert.equal(p.supplies(7000,83,37,'ld82').has('可以挖萝卜的铲子'),false);
  } finally { globalThis.document = prev; }
});

test('里拉拉旧存档按最高段数追踪，七段改去打项圈，九段改去打黑衣', () => {
  const root = n => item('白萝卜',1,`咬过的白萝卜 (${n}/11)`);
  const p = panel(bag(item('不可思议的贝壳'), item('上等白萝卜'), root(1), root(3), root(2)), [], [71,82,83], [4,81]);
  p.status.pets = [{name:'雷尔胖',level:1},{name:'波波顿',level:1}];
  p.currentFloor = () => 7000;
  for (const id of ['ld82','ld83']) {
    p.trackedFor = ''; p.trackedId = id;
    const step = () => p.debugTracked().step;
    assert.match(step().text,/第 3\/11 段/);
    p.status.items.push(root(7));
    assert.equal(step().where.who,'格尔希洛出没处');
    p.status.items.push(root(9));
    assert.equal(step().where.who,'不良少年出没处');
    p.status.items.push(root(10));
    assert.equal(step().where.who,'少年');
    p.status.items.splice(-3);
  }
});

test('动物园按持有人显示三宠，只在拉斯基共用步骤合并，分流后保留交宠与领铠', () => {
  const p = panel(bag(item('不可思议的贝壳'), item('白萝卜',1,'咬过的白萝卜 (7/11)')), [], [71,82,83], [4,81]);
  p.currentFloor = () => 7000;
  const mates = [{name:'雷尔胖',level:1,holder:'青川'}, {name:'波波顿',level:1,holder:'青川'}];
  p.partyPets = () => mates;
  const zoo = () => p.visibleRows(p.rows(p.ctx())).filter(r => ['ld82','ld83'].includes(r.q.id));
  assert.equal(zoo().length,1);
  assert.match(zoo()[0].collection,/雷尔胖（青川）.*波波顿（青川）.*拉斯基（缺）/);
  assert.equal(zoo()[0].s.step.where.who,'格尔希洛出没处');
  mates[1].level = 70;
  assert.equal(zoo().length,1);
  assert.match(zoo()[0].collection,/波波顿（青川）/);
  mates[1].level = 1;
  p.status.pets.push({name:'动物园养的拉斯基',level:1});
  assert.equal(zoo().length,2);
  assert.match(zoo()[0].collection,/拉斯基（自己）/);
});

test('精灵王共用导航，领过两代后无须携带，缺守护兽时分开指引', () => {
  const p = panel([], [], [71], [4,39,40,42,46,69,70,72,180]);
  p.status.pets = [{name:'乌力', level:80}, {name:'凯比', level:100, transmigration:1}];
  const rows = () => p.visibleRows(p.rows(p.ctx())).filter(r => ['ttrans','tpet','tpet2'].includes(r.q.id));
  assert.equal(rows().length, 2);
  p.status.pets.push({name:'大地守护兽', petId:693, level:1});
  for (const floor of [32010,32020,32021]) {
    p.currentFloor = () => floor;
    assert.equal(rows().length, 1);
    assert.match(rows()[0].s.step.text, /先转宠物，再转人物/);
    assert.equal(rows()[0].s.step.where.floor, floor);
    assert.equal(p.visibleRows(p.rows(p.ctx()), 'tpet2').find(r => r.q.id === 'ttrans').s.step.subquest, 'tpet2');
  }
  p.end[5] = 0;
  assert.equal(rows().length, 2);
  p.end[2] = 0;
  assert.equal(p.debugStates().find(r => r.id === 'tpet').kind, 'locked');
});

test('可接支线按等级平铺，跨村不分组，任务行不重复状态', t => {
  const p = panel([], [], [], []);
  const node = () => ({ children: [], classList: { add() {} }, setAttribute() {}, append(...items) { this.children.push(...items); } });
  const previous = globalThis.document;
  globalThis.document = {createElement: node};
  t.after(() => { globalThis.document = previous; });
  p.updateTracker = () => {};
  p.currentFloor = () => 1001;
  p.floorName = f => ({100:'萨伊那斯', 1000:'萨姆吉尔村', 1001:'萨姆吉尔的武器店', 8200:'英雄战场', 8216:'白狼勇士公会'})[f];
  p.routeTarget = () => ({qid:'test100', title:'测试'});
  p.rows = () => [100,8200,8216,1001,1000].map(f => ({
    q: {id:'test'+f, title:'任务'+f, level:f}, s:{kind:'todo', step:{where:{floor:f}}}
  }));
  p.stepCard = r => r?.q.id ?? node();
  p.checkinCard = node;
  const list = node();
  p.renderBody(list);
  const groups = list.children.filter(n => n.className === 'qarea');
  assert.equal(groups.length, 1);
  const [summary, ...entries] = groups[0].children;
  assert.equal(summary.textContent, '可接');
  assert.equal(summary.children[0].textContent, '5');
  assert.deepEqual(entries.map(b => b.value), ['test100','test1000','test1001','test8200','test8216']);
  assert.ok(entries.every(b => !b.children[1].textContent));
  assert.equal(groups[0].open, true);
});

test('猜谜塔查克等三十关直接对话只取一张通用券，优先主角已有的券', () => {
  const a = '猜拳的参加券', b = '猜谜的参加票';
  const needs = (own, mate, floor = 801, x = 18, y = 19) => {
    const p = panel(bag(...own.map(n=>item(n))),[bag(...mate.map(n=>item(n)))],[],[]);
    p.currentFloor = () => floor;
    return [...p.supplies(floor,x,y)];
  };
  for (const base of [800,820,840]) for (let i=0;i<10;i++) {
    for (const n of [a,b]) assert.deepEqual(needs([], [n],base+i,i%2 ? 18 : 29), [[n,1]]);
  }
  assert.deepEqual(needs([b],[a]), [[b,1]]);
  assert.deepEqual(needs([a,b],[]), [[a,1]]);
  assert.deepEqual(needs([],[a,b]), [[a,1]]);
  assert.deepEqual(needs(['道具交换卷','入场卷 A'],[]), []);
  assert.deepEqual(needs([],[a],801,34,23), []);
  assert.deepEqual(needs([],[b],812,28,14), []);
});

test('博士接单只提醒一次，已带的伙伴宠物计入下一轮，首轮交完不再要求重复抓', async () => {
  const { preparation, prepStarts } = await import('../src/ui/quest_prep.ts');
  for (const id of Object.values(prepStarts)) assert.ok(QUESTS.some(q => q.id === id), id);
  const p = panel(bag(), [], [], []);
  const messages = [];
  p.box = { hidden: true };
  p.got = false;
  p.updateTracker = () => {};
  p.onPreparation = text => messages.push(text);
  p.partyPets = () => [{ name: '贝鲁卡', petId: 191, level: 1, holder: '青川' }];
  p.setFlags([], [1 << 13]);
  assert.deepEqual(messages, []);
  for (let i = 0; i < 2; i++) p.setFlags([], [(1 << 13) | (1 << 15)]);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /鲁尼帖斯 0\/1.*贝鲁卡 1\/1/);
  p.status.pets.push({ name: '鲁尼帖斯', petId: 74, level: 1 });
  assert.match(preparation('e15', p.ctx()), /鲁尼帖斯 1\/1/);
  p.setFlags([1 << 15], [1 << 16]);
  assert.equal(messages.length, 2);
  assert.doesNotMatch(messages[1], /鲁尼帖斯/);
});

test('卡坦两批宠物、跨队道具和随机委托分阶段显示', async () => {
  const { preparation } = await import('../src/ui/quest_prep.ts');
  const p = panel(bag(), [bag(item('合成服 8'))], [35], []);
  assert.match(preparation('m35', p.ctx()), /加格.*邦恩吉.*\n.*克邦凯斯.*加克拉/);
  p.status.items.push(item('火难的戒指'));
  assert.doesNotMatch(preparation('m35', p.ctx()), /加格|邦恩吉/);
  assert.match(preparation('lh126', p.ctx()), /合成服 8 1\/1.*砂鲨 0\/1/);
  p.status.items.push(item('自然的勾玉'));
  assert.doesNotMatch(preparation('lh126', p.ctx()), /砂鲨/);
  assert.match(preparation('m170', p.ctx()), /每轮看新委托书/);
});

test('博士只收休息的贝鲁卡，骑乘、出战、待命和送信都占格但不能交', async () => {
  const { preparation } = await import('../src/ui/quest_prep.ts');
  const p = panel(bag(), [], [16], [15]);
  p.status.player.ridePetNo = 1;
  p.status.battlePet = 0;
  p.status.petState = [0, 0, 1, 4, 0];
  p.status.pets = [24,5,9,8,17].map(level => ({ name:'贝鲁卡', petId:191, level }));
  assert.deepEqual(p.ctx().pets.map(q => q.level), [17]);
  assert.equal(p.ctx().petSpace, false);
  p.status.pets[4] = null;
  assert.match(preparation('e16', p.ctx()), /贝鲁卡 0\/1/);
  assert.equal(p.ctx().petSpace, true);
  p.status.petState[2] = 0;
  assert.match(preparation('e16', p.ctx()), /贝鲁卡 1\/1/);
});

test('默认主线与旧主线存档一致，取消追踪支线后回到主线，六转满级不再提示转生', () => {
  const p = panel([], [], [], [2,3,5,15,16]);
  p.status.player.level = 24;
  p.trackedFor = '';
  for (const id of [null, 'perfect', 'e16']) {
    p.trackedId = id;
    assert.equal(p.debugTracked().qid, 'g1');
  }
  p.trackedId = 'm35';
  assert.equal(p.debugTracked().qid, 'm35');
  p.trackedId = null;
  assert.equal(p.debugTracked().qid, 'g1');
  p.status.player.transmigration = 6;
  assert.ok(p.debugTracked().step.where);
  p.status.player.level = 140;
  assert.equal(p.debugTracked().title, '已完成');
});

test('年青人收走唯一贝壳后可导航补领，伙伴有贝壳时直接去乌力斯凯，再送信取花', () => {
  const shell = '不可思议的贝壳';
  const mates = [bag()];
  const p = panel(bag(), mates, [], [1,2,5,15,16,6]);
  p.status.player.level = 24;
  const goal = () => p.debugTracked().step.where;
  assert.deepEqual(goal(), {floor:4000,x:71,y:97,who:'玛丽娜丝的商人'});
  assert.match(p.debugTracked().step.text, /免费补领/);
  mates[0].push(item(shell));
  assert.deepEqual(goal(), {floor:20401,x:14,y:10,who:'乌力斯凯'});
  assert.equal(p.supplies(20401,14,10).get(shell),1);
  p.status.items.push(item('乌力斯凯的信'));
  assert.equal(goal().who,'乌力斯凯');
  p.now = [1 << 7];
  assert.equal(goal().floor,20404);
  p.status.items.push(item('月光花'));
  assert.equal(goal().floor,20406);
  p.status.items.push(item('乌力美的信'));
  assert.equal(goal().floor,20406);
  p.end[0] |= 1 << 7;
  p.now = [1 << 8];
  assert.equal(goal().who,'乌力斯凯');
});

test('上轮道具不能启动造斧、打工、邮寄、寻根、四圣石或两族送信', () => {
  const old = ['哈恩的斧头','斧头制作依赖书','巴尔的推荐书','采伐许可证','邮寄物',
    'PC团老大悔过书','炎之圣石','埋龙王守护的钥匙','帕鲁的信','给双亲的信'];
  const state = (id, now=[], end=[4,23]) => {
    const p = panel(bag(),[bag(...old.map(n=>item(n)))],now,end);
    return QUESTS.find(q=>q.id===id).state(p.ctx());
  };
  for (const id of ['g18','g20','l37','ld81','lj23']) assert.equal(state(id).kind,'todo',id);
  for (const id of ['gwood','lb64b']) assert.equal(state(id).kind,'locked',id);
  assert.equal(state('g18',[18]).step.where.who,'造斧专家哈恩');
  assert.equal(state('gwood',[],[18]).kind,'doing');
  assert.equal(state('l37',[37]).kind,'doing');
  assert.equal(state('ld81',[81]).step.where.who,'霍特雷敦');
  assert.equal(state('lb64b',[64],[63]).kind,'done');
  assert.equal(state('lj23',[25]).kind,'doing');
});

test('已穿戴的发饰不代替背包里要交的那一件', () => {
  const gear = bag();
  gear[3] = item('母亲的发饰');
  const p = panel(gear,[],[20],[4]);
  const target = () => QUESTS.find(q=>q.id==='g20').state(p.ctx()).step.where.who;
  assert.equal(target(),'吉德的儿子');
  gear.push(item('母亲的发饰'));
  assert.equal(target(),'强恩');
});

test('交巴尔只解锁打工，继续已有的村长女儿进度，换证后才算接单', () => {
  const end = [1,2,3,4,5,6,7,8,13,14,15,16,19];
  const before = panel(bag(item('哈恩的斧头'),item('母亲的发饰')),[],[18,20],end);
  assert.equal(before.debugStates().find(s=>s.id==='g18').kind,'doing');
  assert.equal(before.debugTracked().step.where.who,'樵夫巴尔');
  const after = panel(bag(item('巴尔的推荐书'),item('折断的斧头'),item('母亲的发饰')),[],[20],[...end,18]);
  assert.equal(after.debugStates().find(s=>s.id==='g18').kind,'done');
  const wood = () => after.debugStates().find(s=>s.id==='gwood');
  assert.equal(wood().kind,'todo');
  assert.equal(wood().step.where.who,'木材商人赛尚');
  assert.equal(after.debugTracked().step.where.who,'强恩');
  assert.match(after.debugTracked().title,/继续/);
  after.status.items = bag(item('采伐许可证'));
  assert.equal(wood().kind,'doing');
  after.status.items = bag();
  assert.equal(wood().kind,'done');
  const fresh = panel(bag(item('巴尔的推荐书')),[],[],[...end,18]);
  assert.match(fresh.debugTracked().title,/可接/);
  assert.equal(fresh.debugTracked().step.where.who,'吉德的朋友凯伊');
});

test('猜谜塔查克等三十关直接对话只取一张通用券，优先主角已有的券', () => {
  const a = '猜拳的参加券', b = '猜谜的参加票';
  const needs = (own, mate, floor = 801, x = 18, y = 19) => {
    const p = panel(bag(...own.map(n=>item(n))),[bag(...mate.map(n=>item(n)))],[],[]);
    p.currentFloor = () => floor;
    return [...p.supplies(floor,x,y)];
  };
  for (const base of [800,820,840]) for (let i=0;i<10;i++) {
    for (const n of [a,b]) assert.deepEqual(needs([], [n],base+i,i%2 ? 18 : 29), [[n,1]]);
  }
  assert.deepEqual(needs([b],[a]), [[b,1]]);
  assert.deepEqual(needs([a,b],[]), [[a,1]]);
  assert.deepEqual(needs([],[a,b]), [[a,1]]);
  assert.deepEqual(needs(['道具交换卷','入场卷 A'],[]), []);
  assert.deepEqual(needs([],[a],801,34,23), []);
  assert.deepEqual(needs([],[b],812,28,14), []);
});

test('山顶到点找不到不死鸟才换路，看到实际位置优先，拿到羽毛改去伊拉', async () => {
  const { preparation } = await import('../src/ui/quest_prep.ts');
  const p = panel(bag(), [], [40], [4]);
  p.currentFloor = () => 20309;
  p.trackedFor = ''; p.trackedId = 'tfire';
  p.seen = () => false;
  p.currentPos = () => ({x:43,y:70});
  const target = () => p.debugTracked().step.where;
  assert.equal(target().x,46);
  p.currentPos = () => ({x:45,y:46});
  assert.equal(target().x,55);
  assert.equal(target().x,55);
  p.seen = (name, spot) => name === '不死鸟' && spot?.x === 32;
  assert.equal(target().x,32);
  assert.equal(preparation('tfire', p.ctx()), '不死鸟的羽毛[火] 0/1');
  p.status.items.push(item('不死鸟的羽毛[火]'));
  assert.equal(preparation('tfire', p.ctx()), '不死鸟的羽毛[火] 1/1');
  assert.equal(p.debugTracked().step.tip, undefined);
  assert.equal(target().floor,30016);
});

test('火精灵从拉多拉三楼直接上山，落地保持本区目标，看到别区的不死鸟才换路', () => {
  const p = panel(bag(), [], [40], [4]);
  p.trackedFor = ''; p.trackedId = 'tfire';
  p.currentFloor = () => 20304;
  p.currentPos = () => ({x:65,y:7});
  const goal = () => p.debugTracked().step.where;
  assert.equal(goal().x,18);
  p.currentFloor = () => 20309;
  p.currentPos = () => ({x:20,y:25});
  assert.equal(goal().x,18);
  p.seen = (name, spot) => name === '不死鸟' && spot?.x === 46;
  assert.equal(goal().x,46);
  p.currentFloor = () => 20304;
  assert.equal(goal().x,46);
});

test('跟随主线可先追踪火洞，前往后保持，完成后恢复推荐', t => {
  const storage = globalThis.localStorage;
  globalThis.localStorage = {getItem:()=>null,setItem(){}};
  t.after(() => { globalThis.localStorage = storage; });
  const p = panel([], [], [], [4]);
  const node = () => ({ children: [], classList: { add() {} }, setAttribute() {}, append(...items) { this.children.push(...items); } });
  const previous = globalThis.document;
  globalThis.document = {createElement: node};
  t.after(() => { globalThis.document = previous; });
  Object.assign(p, {box:{hidden:true}, list:node(), daily:true, updateTracker(){}, floorName:String, tipOpen:new Set(), rate:()=>null, trackedFor:'', trackedId:'perfect'});
  p.status.player.level = 69;
  p.detail = node();
  p.render = () => {
    p.list = node(); p.detail = node();
    p.renderBody(p.list, p.detail);
  };
  const spirits = () => p.list.children.find(g => g.children?.[0]?.textContent === '四大精灵').children;
  const find = (n, text) => n.textContent === text ? n : n.children?.map(child => find(child, text)).find(Boolean);
  p.render();
  assert.equal(spirits()[0].children[0].textContent, '0/4');
  spirits()[4].onclick();
  assert.equal(find(p.detail, '追踪'), undefined);
  assert.match(p.detail.children[1].children.at(-1).textContent, /65|任意一个/);
  spirits()[3].onclick();
  assert.match(p.detail.children[1].children.at(-1).textContent, /70/);
  spirits()[2].onclick();
  assert.equal(p.debugTracked().qid, 'e2');
  find(p.detail, '追踪').onclick();
  assert.equal(p.debugTracked().qid, 'tfire');
  let target;
  p.onGuide = (...args) => { target = args; };
  find(p.detail, '前往').onclick();
  assert.equal(target[4], 'tfire');
  assert.equal(p.tracked, 'tfire');
  p.end[1] = 1 << 8;
  assert.equal(p.debugTracked().qid, 'e2');
  p.render();
  assert.equal(spirits()[0].children[0].textContent, '1/4');

});

test('任务看板共用物品图号，缺件和复杂条件保留原意', async t => {
  const { preparation } = await import('../src/ui/quest_prep.ts');
  const p = panel(bag(item('拉鲁的项链')), [], [39], [4]);
  const node = () => ({ children: [], append(...items) { this.children.push(...items); } });
  const previous = globalThis.document;
  globalThis.document = { createElement: node };
  t.after(() => { globalThis.document = previous; });
  const display = (id, prep) => {
    const card = node();
    p.appendGoods(card, {q:{id}, s:{kind:'doing'}, prep});
    const flatten = n => [n, ...n.children.flatMap(flatten)];
    return flatten(card);
  };
  const earth = display('tearth', preparation('tearth', p.ctx()));
  assert.deepEqual(earth.filter(n => n.src).map(n => n.src.split('?')[0]),
    [22039,24222,22026].map(id => '/api/gra/' + id + '.png'));
  assert.deepEqual(earth.filter(n => ['held','missing'].includes(n.className)).map(n => n.textContent), ['1/1','0/1']);
  const optional = '女神之泪 0/1（可选）';
  assert.ok(display('lj165', optional).some(n => n.textContent === optional));
  assert.equal(display('m53', '').filter(n => n.src).length, 5);
});
