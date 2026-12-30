import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { World, DIRS } = await import('../src/world/world.ts');

test('迷宫窄道掉头去出口时，队友不挡路，守卫仍会拦路', () => {
  const w = new World();
  w.map = { floor: 122, w: 5, h: 1, block: [0, 0, 0, 0, 0] };
  w.floors = { names: { 118: '迷宫' }, warps: [[122, 4, 0, 118, 1, 1]] };
  w.eventAt.set(4, 3);
  const actor = (gx, kind) => ({ gx, gy: 0, spread() {}, root: { visible: true }, data: { kind, name: '守卫' } });
  w.self = actor(0, 1);
  w.actors.set('me', w.self);
  w.actors.set('mate', actor(1, 1));
  w.setParty(['me', 'mate']);
  const plan = () => {
    w.path = [];
    w.nav = { floor: 118, label: '下一层' };
    w.navAt = -1000;
    w.navStep();
  };
  plan();
  assert.deepEqual(w.path, [2, 2, 2, 2]);
  w.actors.set('guard', actor(2, 2));
  plan();
  assert.deepEqual(w.path, [2]);
  assert.equal(w.nav, null);
});

test('回奇努伊村时，北吉鲁山岭通往隔山的落脚点，不能借用福尔德村出口', () => {
  const w = new World();
  w.map = { floor: 300, w: 9, h: 1, block: [0, 0, 0, 1, 0, 1, 0, 0, 0] };
  w.self = { gx: 1, gy: 0 };
  w.floors = { names: {}, warps: [
    [300, 0, 0, 30401, 1, 1], [30401, 2, 2, 300, 4, 0],
    [300, 2, 0, 30307, 1, 1], [30307, 2, 2, 30306, 1, 1],
    [30306, 2, 2, 300, 6, 0], [300, 8, 0, 5000, 1, 1],
    [5000, 2, 2, 6000, 1, 1],
  ] };
  w.nav = { floor: 6000, label: '盖洛比' };
  w.navAt = -1000;
  w.navStep();
  assert.deepEqual(w.path, [2]); // 往东走通路，不能向西折返山岭
});

test('点地上的宠物走到相邻格拾取，脚下用 -1，消失后不误捡，不触发 NPC 对话', () => {
  const w = new World();
  w.map = { floor: 31806, w: 4, h: 1, block: [0, 0, 0, 0] };
  w.self = { gx: 0, gy: 0, face() {} };
  const pet = { gx: 2, gy: 0, spread() {}, root: { visible: true }, data: { id: 'pet', kind: 3, name: '奥卡洛斯' } };
  w.actors.set('pet', pet);
  const calls = [];
  w.onLook = () => assert.fail('不应对宠物说 hi');
  w.onPickPet = dir => calls.push(dir);
  w.talkTo(pet);
  assert.deepEqual(w.path, [2]);
  w.self.gx = 1;
  w.finishTalk();
  w.self.gx = 2;
  w.talkTo(pet);
  w.actors.delete('pet');
  w.talkTo(pet);
  assert.deepEqual(calls, [2, -1]);
});

test('奇努伊村转机去碧青洞窟，找到常驻加美航空并提示目的地', async (t) => {
  const w = new World();
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({
    names: { 4000: '卡鲁它那村' },
    warps: [[6000, 44, 84, 4000, 92, 72, 3, 1], [4000, 104, 55, 21214, 1, 1]],
  }) }));
  await w.loadFloors();
  w.map = { floor: 6000, w: 100, h: 100, block: Array(10000).fill(0) };
  w.self = { gx: 46, gy: 82, face() {} };
  w.marker = {};
  w.nav = { floor: 21214, label: '水的守护兽' };
  w.navAt = -1000;
  const plane = { gx: 44, gy: 81, root: { visible: true }, data: { id: 'plane', kind: 2, name: '加美航空' } };
  w.actors.set('plane', plane);
  const calls = [];
  w.onLook = dir => calls.push(dir);
  w.onNav = msg => calls.push(msg);
  w.navStep();
  assert.deepEqual(w.floors.warps[0], [6000, 44, 81, 4000, 92, 58, 3, 1]);
  assert.match(calls[0], /卡鲁它那村/);
  assert.deepEqual(w.path, [7]);
  w.self.gx = 45; w.self.gy = 81;
  w.finishTalk();
  assert.equal(calls[1], 6);
  assert.equal(w.nav.floor, 21214);
});

test('采石后回碧青优先走福尔德方向，保留 14 楼目标', () => {
  const w = new World();
  w.map = { floor: 30305, w: 5, h: 1, block: [0, 0, 0, 0, 0] };
  w.self = { gx: 2, gy: 0 };
  w.floors = { names: {}, warps: [
    [30305, 0, 0, 30306, 1, 1], [30306, 2, 2, 21214, 1, 1],
    [30305, 4, 0, 30304, 1, 1], [30304, 2, 2, 30303, 1, 1], [30303, 2, 2, 21214, 1, 1],
  ] };
  w.nav = { floor: 21214, label: '水的守护兽' };
  w.navAt = -1000;
  w.navStep();
  assert.deepEqual(w.path, [2, 2]);
  assert.equal(w.nav.floor, 21214);
});

test('碧青材料齐了在多多村附近仍指向水守护兽，进入水苍后改找贤者', async () => {
  const { LATE_TRANS_QUESTS } = await import('../src/ui/quest_late_trans.ts');
  const q = LATE_TRANS_QUESTS.find(q => q.id === 'twater');
  const step = floor => q.state({ floor, end: n => n === 4 || n === 39, now: n => n === 46,
    has: name => ['深蓝色石头', '群青的水'].includes(name) }).step;
  assert.match(step(200).text, /73，696/);
  assert.equal(step(3200).where.floor, 21214);
  assert.match(step(21201).text, /8 楼/);
  assert.equal(step(21215).where.floor, 21308);
});

test('东吉鲁山岭重开真红导航，带路和地图都指向达那村一侧的出口', () => {
  // 三个洞口都回到 300，但只有 30105 落在通往达那村的那一侧。
  const warps = [
    [30101, 0, 0, 300, 393, 245], [30101, 4, 0, 30103, 0, 0],
    [30103, 0, 0, 30101, 4, 0], [30103, 2, 1, 30104, 1, 0],
    [30103, 4, 0, 30105, 1, 0], [30104, 4, 0, 300, 434, 250],
    [30105, 4, 0, 300, 452, 223], [300, 452, 223, 30105, 4, 0],
    [300, 510, 151, 5100, 49, 37],
    [5100, 22, 31, 5106, 16, 49],
  ];
  for (const [floor, next] of [[30101, 30103], [30103, 30105], [30105, 300]]) {
    const w = new World();
    w.map = { floor, w: 5, h: 2, block: [] };
    w.self = { gx: 1, gy: 0 };
    w.floors = { names: {}, warps };
    w.nav = w.goal = { floor: 5106, x: 26, y: 15, label: '真红' };
    w.navAt = -1000;
    w.navStep();
    assert.deepEqual(w.goalDoors(), { next, tiles: [[4, 0]] });
    assert.deepEqual(w.path, [2, 2, 2]);
    assert.equal(w.nav.floor, 5106);
  }
});

test('带羽毛从福村找伊拉，跳过步行村口和西吉鲁航班，提示北吉鲁区', () => {
  const w = new World();
  w.map = { floor: 5000, w: 70, h: 70, block: [] };
  w.floors = { names: { 300: '吉鲁岛' }, warps: [
    [5000, 57, 22, 300, 264, 416], [5000, 45, 60, 300, 159, 296, 3, 1],
    [5000, 43, 59, 300, 166, 94, 3, 1], [300, 383, 299, 30016, 28, 99],
  ] };
  w.self = { gx: 43, gy: 56 };
  w.actors.set('plane', { gx: 43, gy: 59, root: { visible: true }, data: { kind: 2, name: '加美航空' } });
  w.nav = w.goal = { floor: 30016, x: 26, y: 30, label: '伊拉' };
  w.navAt = -1000;
  w.talkTo = a => a.data.name === '加美航空';
  let msg;
  w.onNav = text => { msg = text; };
  w.navStep();
  assert.match(msg, /北吉鲁区/);
  assert.deepEqual(w.goalDoors(), { next: 300, tiles: [[43, 59]] });
});

test('深红九楼找伊拉，先找同层守护兽过门，不能退回八楼', async t => {
  const w = new World();
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({
    names: { 30016: '深红的洞窟地下９楼' },
    warps: [[30016, 28, 99, 30008, 50, 54], [30008, 50, 54, 30016, 28, 99]],
  }) }));
  await w.loadFloors();
  const block = Array(4000).fill(0);
  block.fill(1, 65 * 40, 66 * 40);
  w.map = { floor: 30016, w: 40, h: 100, block };
  w.self = { gx: 28, gy: 99 };
  w.nav = { floor: 30016, x: 26, y: 30, label: '伊拉' };
  w.navAt = -1000;
  let guard;
  w.navTalk = step => { guard = step; };
  w.navStep();
  assert.deepEqual(guard, [30016, 26, 66, 30016, 26, 63, 3, 1]);
});

test('四圣石去泰坦驻地先找通行证守卫，不绕行同图传送点', () => {
  const w = new World();
  w.map = {floor:500,w:8,h:1,block:[0,0,0,0,0,1,1,0]};
  w.self = {gx:2,gy:0};
  const gate = [500,4,0,5532,0,22,3,1];
  w.floors = { names:{}, warps:[[500,1,0,500,7,0],[500,7,0,5532,0,21],gate] };
  let target;
  w.navTalk = e => { target = e; };
  w.nav = {floor:5532,x:31,y:13,label:'泰坦队长'};
  w.navAt = -10000;
  w.navStep();
  assert.deepEqual(target,gate);
});

test('旧传送表里杭得的拒绝对白不能当作去哈罗山的捷径，持证进矿保留', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({ names: {}, warps: [
    [7109, 24, 4, 30691, 87, 68, 2, 0],
    [7109, 24, 4, 60100, 55, 69, 3, 1],
    [7109, 28, 16, 7108, 0, 7],
    [30691, 1, 1, 20105, 1, 1],
    [7108, 1, 1, 20105, 1, 1],
  ] }) }));
  const w = new World();
  await w.loadFloors();
  assert.equal(w.nextFloor(7109, 20105), 7108);
  assert.equal(w.nextFloor(7109, 60100), 60100);
});

test('萨伊洛三楼守门兽补齐两种四楼入口，已有的路线不重复', async (t) => {
  const egg = [60065, 74, 57, 60069, 32, 38, 3, 1];
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({
    names: { 60066: '萨伊洛山洞第四层', 60069: '萨伊洛山洞第四层' }, warps: [egg],
  }) }));
  const w = new World();
  await w.loadFloors();
  assert.deepEqual(w.warpsFrom(60065), [egg, [60065, 74, 57, 60066, 32, 38, 3, 1]]);
});

test('魔龙阵三楼中途续走避开回入口的陷阱，二楼不同落点不算反复绕圈', () => {
  const w = new World();
  const entries = [
    [69, 48, 69, 37], [44, 24, 34, 24], [44, 72, 57, 72], [19, 72, 19, 60], [44, 48, 44, 48],
  ];
  w.floors = { names: {}, warps: [
    [60074, 81, 72, 60072, 69, 75], [60074, 59, 72, 60074, 57, 72],
    ...entries.map(([, , x, y]) => [60073, x, y, 60073, x, y]),
  ] };
  w.nav = { floor: 60072, x: 44, y: 48, label: '布洛沙达' };
  const enter = (floor, gx, gy, doors) => {
    w.map = { floor, w: 90, h: 90, block: Array(8100).fill(0) };
    w.self = { gx, gy };
    w.floodRegion = () => new Set(doors);
    w.navAt = -1000;
    w.path = [];
    w.navStep();
    assert.ok(w.nav && w.path.length);
    return w.path.reduce(([x, y], d) => [x + DIRS[d][0], y + DIRS[d][1]], [gx, gy]);
  };
  assert.deepEqual(enter(60074, 69, 72, ['81,72', '59,72']), [59, 72]);
  for (const [x, y, tx, ty] of entries) {
    w.navFloor = 60074;
    const end = enter(60073, x, y, [`${tx},${ty}`]);
    if (x === tx && y === ty) assert.equal(w.path.length, 1);
    else assert.deepEqual(end, [tx, ty]);
  }
});

test('萨伊洛飞龙迷宫连续换层十二次，四楼 43,32 续走选 41,35', () => {
  const w = new World();
  const rooms = [
    [121,8,104,50], [51,36,51,29], [103,36,56,23], [37,7,30,7],
    [45,23,29,48], [8,29,8,35], [27,60,39,60], [19,35,19,29],
    [40,49,45,34], [30,17,37,17], [56,33,93,38], [41,29,41,35],
  ];
  w.floors = { names: {}, warps: rooms.flatMap(([x,y,a,b], i) => {
    const f = 60067 - i % 2, to = 60066 + i % 2;
    const [dx,dy] = rooms[i + 1] ?? [93,51];
    return [[f,x,y,to,0,0], [f,a,b,to,dx,dy]];
  }) };
  w.nav = { floor: 60067, x: 120, y: 117, label: '布兰恩' };
  for (const [i, [x,y,a,b]] of rooms.entries()) {
    w.map = { floor: 60067 - i % 2, w: 130, h: 130, block: [] };
    w.self = i === 11 ? { gx: 43, gy: 32 } : { gx: x, gy: y };
    w.floodRegion = () => new Set([`${x},${y}`, `${a},${b}`]);
    w.farPath = targets => targets.has(117 * 130 + 120) ? null : [...targets];
    w.navAt = -1000;
    w.path = [];
    w.navStep();
    assert.ok(w.nav);
    assert.deepEqual(w.path, [b * 130 + a]);
  }
});

test('萨伊洛山顶去蒙达只确认一次回记录点，换图后继续带路，取消则留在山顶', async () => {
  const w = new World();
  w.floors = { names: {}, warps: [[60068,25,33,60067,87,109], [705,82,364,60300,7,29], [60300,55,13,60302,1,16]] };
  w.loadFloors = async () => {};
  w.map = { floor: 60068, w: 60, h: 60, block: [] };
  w.self = { gx: 26, gy: 35 };
  w.goal = { floor: 60302, x: 15, y: 15, label: '葳娜' };
  const run = () => { w.navAt = -1000; w.navStep(); };
  let asks = 0;
  w.onMazeExit = async () => ++asks > 1;
  assert.equal(w.goalDoors(), null);
  await w.navigateTo(60302, 15, 15, '葳娜');
  run();
  await Promise.resolve();
  assert.equal(w.nav, null);
  await w.navigateTo(60302, 15, 15, '葳娜');
  run(); run();
  await Promise.resolve();
  run();
  assert.equal(asks, 2);
  assert.deepEqual(w.path, []);
  w.map = { floor: 705, w: 100, h: 400, block: [] };
  w.self = { gx: 82, gy: 363 };
  run();
  assert.equal(w.nav.floor, 60302);
  assert.equal(w.path.length, 1);
});

test('蒙达导航不借道白狼和暗灵试炼，仍能进入职业试炼', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({ names: {}, warps: [
    [8216,28,23,8219,153,5,3,1], [8219,40,74,60312,22,24,3,1],
    [8218,17,21,8221,6,27,3,1], [8221,120,85,60312,22,24,3,1],
  ] }) }));
  const w = new World();
  await w.loadFloors();
  assert.equal(w.nextFloor(8216, 60312), null);
  assert.equal(w.nextFloor(8218, 60312), null);
  assert.equal(w.nextFloor(8216, 8219), 8219);
  assert.equal(w.nextFloor(8218, 8221), 8221);
});

test('漆黑入口先过吉鲁岛同图守卫，再找第二位守门人', async t => {
  const w = new World();
  t.mock.method(globalThis,'fetch',async()=>({json:async()=>({names:{},warps:[
    [300,108,225,32001,29,3,3,1],[32001,38,12,32010,6,57],
  ]})}));
  await w.loadFloors();
  w.map={floor:300,w:600,h:600,block:[]};
  w.self={gx:544,gy:162};
  assert.deepEqual(w.routeStep(32010,new Set(['103,228']),true,true),[300,103,228,300,105,228,3,1]);
  w.self={gx:105,gy:228};
  assert.equal(w.routeStep(32010,new Set(['108,225']),true,true)[3],32001);
});

test('漆黑三四楼按落点判绕圈，九楼和十一楼选通往任务区的楼梯',()=>{
  const w=new World();
  w.floors={names:{},warps:[
    [32009,10,5,32010,10,4],[32009,22,5,32010,6,57],
    [32011,12,16,32012,10,9],[32011,29,16,32012,27,9],[32012,33,9,32016,54,42],
  ]};
  w.nav={floor:32010,x:54,y:30,label:'守护兽'};
  const step=(floor,gx)=>{
    w.map={floor,w:100,h:100,block:[]};
    w.self={gx,gy:1};w.path=[];w.navAt=-1000;
    w.navStep();
    return w.path.reduce(([x,y],d)=>[x+DIRS[d][0],y+DIRS[d][1]],[gx,1]);
  };
  for(let i=0;i<8;i++)w.floors.warps.push([32003+i%2,i+1,2,i===7?32009:32004-i%2,i+2,1]);
  for(let i=0;i<8;i++){step(32003+i%2,i+1);assert.ok(w.nav);}
  assert.deepEqual(step(32009,4),[22,5]);
  w.nav={floor:32016,x:31,y:43,label:'考古家'};
  assert.deepEqual(step(32011,10),[29,16]);
});

test('漆黑十六楼和精灵王房间都能通过同图守门人', async t => {
  const w = new World();
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({ names: {}, warps: [
    [32015,54,42,32016,54,42], [32016,31,35,32017,31,35], [32020,20,9,32021,29,57,3,1],
  ] }) }));
  await w.loadFloors();
  w.map = { floor: 32016 };
  w.self = { gx: 30, gy: 44 };
  assert.deepEqual(w.routeStep(32017, new Set(['31,39']), true, true), [32016,31,39,32016,31,37,3,1]);
  w.map = { floor: 32021 };
  w.self = { gx: 29, gy: 57 };
  w.navGoalRegion = new Set(['32,47']);
  assert.deepEqual(w.routeStep(32021, new Set(['31,51']), true, true), [32021,31,51,32021,32,47,3,1]);
});

test('火转取羽毛在拉多拉回廊找守门人过关，不折返回加鲁卡，过关后继续进拉多拉洞窟', async t => {
  const w = new World();
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({
    names: { 200: '加鲁卡', 20301: '拉多拉的回廊', 20302: '拉多拉洞窟１楼', 20309: '拉多拉山山顶' },
    warps: [
      [200, 421, 577, 20301, 18, 6], [20301, 18, 6, 200, 421, 577],
      [200, 501, 647, 20301, 281, 125], [20301, 281, 125, 200, 501, 647],
      [20301, 200, 40, 20301, 200, 37],
      [20301, 228, 27, 20302, 65, 6], [20302, 65, 6, 20301, 228, 27],
      [20302, 38, 87, 20306, 65, 5], [20306, 34, 59, 20307, 44, 75], [20307, 8, 31, 20309, 43, 70],
    ],
  }) }));
  await w.loadFloors();
  assert.ok(w.warpsFrom(20301).some(e => e[1] === 200 && e[2] === 39 && e[3] === 20301 && e[4] === 200 && e[5] === 41 && e[6] === 3 && e[7] === 1));
  const W = 290, H = 130;
  const block = Array(W * H).fill(0);
  // 还原真实 20301 隔墙：门外(18,6)/(281,125)与门内(200,41)/(228,27)只隔着 (200,39) 守门人和 (200,40) 回程格
  for (let x = 0; x <= 210; x++) if (x !== 200) block[39 * W + x] = 1;
  for (let y = 0; y <= 39; y++) block[y * W + 210] = 1;
  // 门外 (281,125) 放到门外一侧（y<39, x<210），让它与 (18,6) 同区，验证不会经加鲁卡折返
  w.floors.warps[2] = [200, 501, 647, 20301, 50, 30];
  w.floors.warps[3] = [20301, 50, 30, 200, 501, 647];
  w.byFloor.clear();
  w.map = { floor: 20301, w: W, h: H, block };
  w.eventAt.set(40 * W + 200, 3);
  w.self = { gx: 18, gy: 6, face() {} };
  w.nav = w.goal = { floor: 20309, x: 46, y: 45, label: '不死鸟（拉多拉山山顶）' };
  const msgs = [];
  w.onNav = text => msgs.push(text);
  // 门外远处：走向守门人，不折返回 200
  w.navAt = -1000;
  w.navStep();
  assert.ok(w.nav && w.path.length > 0);
  assert.deepEqual(w.goalDoors(), { next: 20301, tiles: [[200, 39]] });
  const end = w.path.reduce(([x, y], d) => [x + DIRS[d][0], y + DIRS[d][1]], [18, 6]);
  assert.ok(Math.abs(end[0] - 200) <= 2 && Math.abs(end[1] - 39) <= 2);
  // 走到守门人跟前：触发对话、提示过关并保留带路状态
  w.self.gx = 200; w.self.gy = 38; w.path = [];
  const guard = { gx: 200, gy: 39, root: { visible: true }, data: { id: 'g', kind: 2, name: '拉特拉的守门人' } };
  w.actors.set('g', guard);
  let talked = false;
  w.talkTo = a => { talked = a === guard; return true; };
  w.navAt = -1000;
  w.navStep();
  assert.equal(talked, true);
  assert.ok(w.nav);
  assert.match(msgs.at(-1), /拉特拉的守门人.*对话或战斗/);
  // 过关传到门内 (200,41) 后：自动继续走向拉多拉洞窟 1 楼入口 (228,27)
  w.self.gx = 200; w.self.gy = 41; w.path = [];
  w.navAt = -1000;
  w.navStep();
  assert.ok(w.nav && w.path.length > 0);
  const toCave = w.path.reduce(([x, y], d) => [x + DIRS[d][0], y + DIRS[d][1]], [200, 41]);
  assert.deepEqual(toCave, [228, 27]);
});

test('火转取羽毛保留前往目标，不展开过关路线', async () => {
  const { LATE_TRANS_QUESTS } = await import('../src/ui/quest_late_trans.ts');
  const q = LATE_TRANS_QUESTS.find(q => q.id === 'tfire');
  const st = q.state({ floor: 20301, end: n => n === 4, now: n => n === 40, has: () => false });
  assert.equal(st.step.where.floor, 20309);
  assert.equal(st.step.tip, undefined);
});

test('琉璃三楼先找大地的审判，过墙后路标和脚步都改去四楼', async t => {
  const w = new World();
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({
    names: { 21003: '琉璃三楼', 21004: '琉璃四楼', 21014: '琉璃十四楼' },
    warps: [[21003,34,28,21002,40,25], [21003,34,6,21004,28,4], [21004,61,64,21014,22,23]],
  }) }));
  await w.loadFloors();
  const block = Array(70 * 70).fill(0);
  block.fill(1, 70 * 8, 70 * 10);
  w.map = { floor: 21003, w: 70, h: 70, block };
  w.self = { gx: 34, gy: 28, face() {} };
  w.nav = w.goal = { floor: 21014, x: 14, y: 14, label: '大地的守护兽' };
  w.navAt = -1000;
  w.navStep();
  assert.deepEqual(w.goalDoors(), { next: 21003, tiles: [[34, 10]] });
  assert.ok(w.path.length > 0);
  w.path = [];
  w.self.gy = 7;
  w.navAt = -1000;
  w.navStep();
  assert.deepEqual(w.path, [0]);
  assert.deepEqual(w.goalDoors(), { next: 21004, tiles: [[34, 6]] });
});

test('不死鸟在山顶不同区域，三楼 65,7 的路标和脚步都按目标入口选路', () => {
  const w = new World();
  w.floors = { names: {}, warps: [
    [20304,65,5,20309,20,25], [20304,44,75,20303,8,43],
    [20303,65,5,20302,64,87], [20302,38,87,20306,65,5],
    [20306,34,59,20307,44,75], [20307,8,31,20309,43,70],
  ] };
  w.floorsLoading = Promise.resolve();
  w.map = {floor:20304, w:80, h:90, block:[]};
  w.self = {gx:65, gy:7};
  for (const [x,y,next,tx,ty] of [[46,45,20303,44,75],[18,13,20309,65,5]]) {
    w.setGoal({floor:20309,x,y,label:'不死鸟'});
    w.nav = w.goal;
    w.navAt = -1000;
    assert.equal(w.goalDoors().next, next);
    w.navStep();
    assert.deepEqual(w.path.reduce(([a,b],d)=>[a+DIRS[d][0],b+DIRS[d][1]],[65,7]),[tx,ty]);
  }
});

test('三楼点前往直上山顶，隔山看见不死鸟也不自动踩回洞口', async () => {
  const { LATE_TRANS_QUESTS } = await import('../src/ui/quest_late_trans.ts');
  const quest = LATE_TRANS_QUESTS.find(q => q.id === 'tfire');
  const target = quest.state({floor:20304,end:n=>n===4,now:n=>n===40,has:()=>false}).step.where;
  const w = new World();
  w.floors = {names:{},warps:[[20304,65,5,20309,20,25],[20309,20,25,20304,65,5]]};
  w.map = {floor:20304,w:80,h:90,block:[]};
  w.self = {gx:65,gy:7};
  w.nav = w.goal = {...target,label:'不死鸟'};
  w.navAt = -1000;
  w.navStep();
  assert.deepEqual(w.path,[0,0]);
  w.map.floor = 20309;
  w.self = {gx:20,gy:25};
  w.actors.set('bird',{gx:46,gy:45,data:{name:'不死鸟',kind:2}});
  w.path = [];
  w.navAt = -1000;
  let msg;
  w.onNav = t => { msg = t; };
  w.navStep();
  assert.equal(w.nav,null);
  assert.deepEqual(w.path,[]);
  assert.match(msg,/再点前往/);
});

test('买巴那姆水壶从地下二楼原路回吉鲁岛，不走深红守门人', () => {
  const w = new World();
  w.floors = { names: {}, warps: [[30502,1,2,30001,1,1],[30502,31,30,30501,1,1],[30501,3,4,300,383,299]] };
  w.goal = { floor: 30504 };
  w.map = { floor: 30502 };
  assert.deepEqual(w.goalDoors(), { next: 30501, tiles: [[31,30]] });
  w.map = { floor: 30501 };
  assert.deepEqual(w.goalDoors(), { next: 300, tiles: [[3,4]] });
});

test('火宝珠与巨大玛恩摩目标在吉鲁西北，进入北吉鲁后连续走西口', () => {
  const w = new World();
  const warps = [[300,398,183,30201,42,25],[30201,11,2,30202,45,19],[30202,11,2,30203,55,40],[30203,50,65,30204,7,42],[30204,13,6,30205,39,9],[30205,10,4,300,272,134]];
  w.floors = { names: {}, warps: [[30201,42,25,300,398,183], ...warps] };
  w.goal = {floor:300,x:159,y:116};
  for (const e of warps) {
    w.map = {floor:e[0]};
    assert.deepEqual(w.giiruWestExit(e[0],w.goal,new Set([`${e[1]},${e[2]}`,'42,25'])),e);
    if (e[0] !== 300) assert.equal(w.goalDoors().next,e[3]);
  }
  assert.equal(w.giiruWestExit(300,w.goal,new Set(['272,134'])),undefined);
  assert.equal(w.giiruWestExit(30201,{...w.goal,x:398}),undefined);
});

test('从地下洞窟带水去深红时，选下楼梯和守人，买壶则选回程', () => {
  const w = new World();
  w.floors = {names:{},warps:[[30501,15,2,300,383,299],[30501,33,35,30502,31,30],[30502,31,30,30501,33,35],[30502,45,41,30001,29,14,3,1]]};
  assert.equal(w.fireExit(30501,30016)[3],30502);
  assert.equal(w.fireExit(30502,30016)[3],30001);
  assert.equal(w.fireExit(30502,30504)[3],30501);
});

test('达那长老房间 24,16 点真红，导航与对话都绕开长老，不朝斜前方误发对话', async () => {
  const w = new World();
  w.floors = {names:{5106:'长老房间'},warps:[]};
  w.map = {floor:5106,w:32,h:20,block:Array.from({length:640},(_,k) => {
    const x=k%32,y=Math.floor(k/32);
    return x>=22 && x<=26 && y>=15 && y<=17 ? 0 : 1;
  })};
  w.self={gx:24,gy:16,face(){}};
  w.marker={};
  function npc(id,gx) {
    const a={gx,gy:15,root:{visible:true},data:{id,name:id,kind:2}};
    w.actors.set(id,a);
    return a;
  }
  npc('达那的长老',25);
  const target=npc('真红',26);
  const looks=[];
  w.onLook=(...args)=>looks.push(args);
  w.onInfo=()=>{};
  await w.navigateTo(5106,26,15,'真红');
  w.navAt=-1000;
  w.navStep();
  assert.deepEqual(w.path,[2]);
  w.navCancel();
  w.talkTo(target);
  assert.deepEqual(w.path,[2]);
  w.finishTalk();
  assert.deepEqual(looks,[]);
  w.self.gx=25;
  w.talkTo(target);
  assert.deepEqual(looks,[[1,'真红',26,15]]);
});


test('前往时地图服务不可用或正在跟随队长，明确说明原因且不留待执行路线',async()=>{
  const w=new World();
  const messages=[];
  w.onNav=(t,done)=>{if(done) messages.push(t)};
  w.loadFloors=async()=>{};
  await w.navigateTo(100,10,10);
  assert.match(messages.pop(),/加载失败/);
  w.floors={warps:[],names:{}};
  w.self={gx:1,gy:1};
  w.party=['leader','me'];
  await w.navigateTo(100,10,10);
  assert.match(messages.pop(),/跟随队长/);
  assert.equal(w.nav,null);
});


test('任务前往停在真红旁只问一次，守门自动答应不带进来，错位和普通地图点击不问',async()=>{
  const w=new World(),looks=[];
  w.floors={warps:[],names:{5106:'长老房间'}};
  w.map={floor:5106,w:35,h:40,block:Array(1400).fill(0)};
  w.self={gx:24,gy:16,face(){}};
  w.marker={};
  for (const [name,gx] of [['达那的长老',25],['真红',26]])
    w.actors.set(name,{gx,gy:15,root:{visible:true},data:{id:name,name,kind:2}});
  w.onLook=(...args)=>{assert.equal(w.navAutoYes(),false);looks.push(args)};
  const go=async(label,auto)=>{
    await w.navigateTo(5106,26,15,label,auto);
    w.navYesUntil=performance.now()+5000;
    w.navAt=-1000;w.navStep();
  };
  await go('真红（达那村长老房间）',true);
  assert.deepEqual(w.path,[2]);assert.equal(looks.length,0);
  w.self.gx=25;w.path=[];w.navAt=-1000;w.navStep();w.navStep();
  assert.equal(w.nav,null);
  assert.deepEqual(looks,[[1,'真红',26,15]]);
  await go('真红',false);
  await go('真红附近出没区',true);
  w.actors.get('真红').data.name='另一名村民';
  await go('真红（达那村长老房间）',true);
  assert.equal(looks.length,1);
});


test('梦幻洞窟落到下一处传送格时，先沿路退一格再重踩，不能斜穿墙角', () => {
  const w = new World();
  w.map = { floor: 41, w: 3, h: 3, block: [1,1,1, 1,0,1, 0,0,0] };
  w.self = {gx:1, gy:1};
  w.floors = {names:{},warps:[[41,1,1,400,97,120]]};
  w.eventAt.set(4,3);
  w.nav = {floor:400, x:100, y:100, label:'奇努伊村'};
  w.navAt=-1000;w.navStep();
  assert.deepEqual(w.path,[4]);
  w.self.gy=2;w.path=[];w.navAt=-1000;w.navStep();
  assert.deepEqual(w.path,[0]);
});


test('吉鲁地下洞窟的传送格与门卫重合时，点门卫而非踩到他脚下', () => {
  const w=new World();
  const guard=[300,247,222,30301,23,37,3,1];
  w.floors={names:{},warps:[guard.slice(0,6),guard]};
  w.map={floor:300,w:250,h:230,block:Array(250*230).fill(0)};
  w.self={gx:247,gy:223};
  w.actors.set('guard',{gx:247,gy:222,root:{visible:true},data:{kind:13,name:'洞窟的守门人'}});
  w.nav={floor:30301,label:'地下1楼'};
  w.navAt=-1000;
  let talk;
  w.navTalk=step=>{talk=step};
  w.navStep();
  assert.deepEqual(talk,guard);
});


test('同格洞窟门卫先退到旁边再对话', () => {
  const w=new World();
  w.map={floor:300,w:3,h:3,block:Array(9).fill(0)};
  w.self={gx:1,gy:1,face(){}};
  w.marker={};
  const gate={gx:1,gy:1,root:{visible:true},data:{kind:13,name:'洞窟的守门人'}};
  w.actors.set('gate',gate);
  assert.equal(w.talkTo(gate),true);
  assert.equal(w.path.length,1);
});
