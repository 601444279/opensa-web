import assert from 'node:assert/strict';
import test from 'node:test';
import { QuestHistory } from '../src/ui/quest_history.ts';
import { teamInventory, observeItems } from '../src/ui/quest_inventory.ts';
import { retrieve, shrineNeed } from '../src/ui/quest_items_auto.ts';
globalThis.window = {};
const { QuestPanel, QUESTS } = await import('../src/ui/quest.ts');
const item = (name, pile = 1, memo = '') => ({ name, pile, memo });
const bag = (...items) => [...Array(9).fill(null), ...items];
function panel(self, mates, now, end) {
  const flags = ns => ns.reduce((a,n) => { a[n>>5] |= 1 << (n&31); return a; }, []);
  return Object.assign(Object.create(QuestPanel.prototype), {
    status: { player: { level: 100 }, pets: [], items: self },
    history: new QuestHistory(), now: flags(now), end: flags(end), got: true,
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

test('签到按服务器回传的当日状态停止追踪，跨日恢复且不写入永久历史', () => {
  const p = panel([], [], [], []);
  p.box = {hidden:true};
  p.updateTracker = () => {};
  p.trackedFor = '';
  const ids = ['checkin'];
  for (const mask of [1,2,4,7,0]) {
    p.setFlags([], [], 0, mask);
    const states = p.debugStates();
    for (const [i,id] of ids.entries()) {
      const s = states.find(r => r.id === id);
      assert.equal(s.kind === 'done', !!mask);
      if (s.kind === 'done') {
        p.trackedId = id;
        assert.notEqual(p.debugTracked().qid, id);
        assert.equal(s.step, undefined);
      }
    }
  }
});

test('神社按主角转数取伙伴的一张卡或签，自己能换时不取', async () => {
  for (const [name, turn] of [['长毛象签·三等',0],['长毛象签·二等',1],['长毛象签·一等',4],
    ['来吉卡（初代）',0],['来吉卡（马年）',1],['来吉卡（羊年）',2],['来吉卡（通用）',0]]) {
    const owner = { items: bag() };
    const mate = { items: bag(item(name),item(name)), ready: () => true, take: async i => {
      owner.items.push(mate.items[i]); mate.items[i] = null; return {ok:true};
    }};
    if (turn) assert.equal(shrineNeed(turn-1, owner.items, [mate]), undefined);
    const need = shrineNeed(turn, owner.items, [mate]);
    assert.deepEqual([...need], [[name,1]]);
    assert.equal(await retrieve(need, owner, [mate], () => true), '');
    assert.equal(mate.items[10].name, name);
    assert.equal(shrineNeed(turn, owner.items, [mate]), undefined);
  }
});

test('神社跳过忙碌伙伴、未开放的签和空签，优先使用主角的通用卡', () => {
  const mates = [{items:bag(item('长毛象签·三等')),ready:()=>false},
    {items:bag(item('长毛象签·没中'),item('长毛象签·二等')),ready:()=>true}];
  assert.equal(shrineNeed(0, bag(), mates), undefined);
  assert.equal(shrineNeed(1, bag(item('来吉卡（通用）')), mates), undefined);
  assert.deepEqual([...shrineNeed(1, bag(item('长毛象签·一等')), mates)], [['长毛象签·二等',1]]);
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
    assert.deepEqual(labels('tearth',145), ['沿途平均 75 级','Boss 最高 82 级']);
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
  check([55],[65,66],[],[[720,'鲁乌',10]],[500,430,410],/练到 30/);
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

test('动物园保持追踪，从伙伴收回玛蕾菲雅，主角宠转后接回拉斯基', () => {
  const p = panel(bag(item('不可思议的贝壳')), [], [82], [4,39,40,42,46,69,70,81]);
  p.trackedId = 'ld82'; p.trackedFor = '';
  p.status.player.level = 119;
  p.status.pets = [{name:'雷尔胖',level:1}, {name:'波波顿',level:1}, {name:'摩娜西普',level:118}];
  p.currentFloor = () => 7000;
  p.maleyHolder = () => ({ id:'c2', name:'阿石' });
  const step = () => {
    const r = p.debugTracked();
    assert.equal(r.qid, 'ld82');
    return r.step;
  };
  assert.match(step().text, /阿石/);
  assert.equal(step().petOwner, 'c2');
  assert.equal(step().where, undefined);
  p.maleyHolder = () => undefined;
  assert.equal(step().where.who, '愿藏的祖母');
  p.status.pets.push({name:'玛蕾菲雅',level:79});
  assert.equal(step().where.floor, 32010);
  p.currentFloor = () => 32011;
  assert.equal(step().where.floor, 32020);
  p.currentFloor = () => 32021;
  assert.equal(step().where.who, '精灵王');
  p.status.pets.pop();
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
  assert.equal(next().who,'愿藏的祖母');
});

test('取回玛蕾菲雅和地图导航共用前往按钮皮肤，点击各走自己的目标', () => {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ className: '' }) };
  try {
    const p = panel([], [], [], []);
    const buttons = [];
    const row = { append: b => buttons.push(b) };
    const calls = [];
    p.onShowMaley = id => calls.push(id);
    p.floorName = () => '伊甸园';
    p.onGuide = (floor,x,y,label,id) => calls.push([floor,x,y,id]);
    for (const compact of [true,false]) {
      p.appendGuide(row, {petOwner:'c2'}, compact, 'ld82');
      p.appendGuide(row, {where:{floor:7000,x:83,y:37,who:'里拉拉'}}, compact, 'ld82');
      const [pet, map] = buttons.splice(0);
      assert.equal(pet.className,map.className);
      assert.equal(pet.className,compact ? '' : 'noskin');
      pet.onclick();
      map.onclick();
    }
    assert.deepEqual(calls,['c2',[7000,83,37,'ld82'],'c2',[7000,83,37,'ld82']]);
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
