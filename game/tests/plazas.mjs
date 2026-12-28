import test from 'node:test';
import assert from 'node:assert/strict';
import { plazas, stallOffsets as layout } from '../src/ui/plazas.ts';

const stallOffsets = layout(1000);
globalThis.location = { port: '5280' };
globalThis.window = {};
const { crowd } = await import('../src/ui/crowd.ts');
const { MiniMap } = await import('../src/ui/minimap.ts');

test('集市横牌不重叠，地图落点留空', () => {
  assert.equal(Object.keys(plazas).length, 24);
  for (const key of Object.keys(plazas)) {
    const slots = layout(+key);
    assert.equal(slots.length, 10);
    for (const [i, [x,y]] of slots.entries()) {
      assert.ok(x || y);
      for (const [u,v] of slots.slice(0,i)) {
        assert.ok(Math.abs(x+y-u-v)*32 >= 192 || Math.abs(y-x-v+u)*24 >= 168, key);
      }
    }
  }
});

test('逛集市走远再回来、换货、开关路人', async t => {
  let tick;
  t.mock.method(globalThis, 'setInterval', fn => { tick = fn; });
  const actors = new Map();
  const [x, y] = plazas[1000];
  const view = { floor: 1000, x, y, w: 160, h: 160 };
  const world = {
    fakeOpen: () => false,
    fakeView: () => view, fakeFloorKind: async () => ({kind:'town'}),
    fakeClear: () => actors.clear(), fakeRemove: id => actors.delete(id),
    fakeAdd: (id, a) => { actors.set(id, a); return true; }, fakePos: id => actors.get(id),
    fakeFree: (u,v) => ![...actors.values()].some(a => a.x === u && a.y === v) && stallOffsets.some(([dx,dy]) => u === x+dx && v === y+dy),
  };
  const market = { enter() {}, update() {}, stalls: [1,1,0,3,5,5,2,2,0,4], sign: String };
  const map = Object.create(MiniMap.prototype);
  const floors = {warps: [], names: {}};
  map.world = {floorsData: () => floors};
  const location = () => map.getLandmarks(1000).find(l => l.name === '集市');
  crowd.attach({world, market});
  tick(); await Promise.resolve(); tick();
  const original = [...actors];
  assert.equal(original.length, 10);
  assert.deepEqual([location().x, location().y], [x,y]);
  view.x += 50; tick(); view.x -= 50; tick();
  assert.deepEqual([...actors], original);
  market.stalls = [0,2]; tick();
  assert.deepEqual([...actors.values()].map(a => [a.x,a.y]), stallOffsets.slice(0,2).map(([u,v]) => [x+u,y+v]));
  crowd.set(false);
  assert.equal(actors.size, 0);
  assert.equal(location(), undefined);
  crowd.set(true);
  assert.ok(location());
});

test('顾客走到货毯旁，转向摊主、停留、再离开，不触发交易', async t => {
  const { DIRS } = await import('../src/world/world.ts');
  let tick, now = 0, seed = 31;
  t.mock.method(globalThis, 'setInterval', fn => { tick = fn; });
  t.mock.method(globalThis, 'setTimeout', () => 0);
  t.mock.method(performance, 'now', () => now);
  t.mock.method(Math, 'random', () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const actors = new Map(), pauses = new Map();
  const [x, y] = plazas[1000];
  const view = { floor: 1000, x, y, w: 160, h: 160 };
  let visits = 0;
  const world = {
    fakeOpen: () => false,
    fakeView: () => view, fakeFloorKind: async () => ({kind:'town'}),
    fakeClear: () => actors.clear(), fakeRemove: id => actors.delete(id),
    fakeAdd: (id, a) => { actors.set(id, a); return true; }, fakePos: id => actors.get(id),
    fakeFree: (u,v) => !(u === x && v === y) && ![...actors.values()].some(a => a.x === u && a.y === v),
    fakeRoute(a,b) { return DIRS.findIndex(([u,v]) => u===Math.sign(b.x-a.x) && v===Math.sign(b.y-a.y)); },
    fakeFace(id,d) {
      const a = actors.get(id);
      if (crowd.debug().people.find(p => p.name === a.name)?.state !== 'shopper') return;
      const [dx,dy] = DIRS[d];
      assert.ok([...actors.values()].some(s => s.sign != null && s.x === a.x + 2*dx && s.y === a.y + 2*dy));
      pauses.set(id, now);
    },
    fakeStep(id,d) {
      const a = actors.get(id), [dx,dy] = DIRS[d];
      if (!this.fakeFree(a.x+dx, a.y+dy)) return false;
      if (pauses.has(id)) {
        assert.ok(now - pauses.get(id) >= 2500);
        pauses.delete(id); visits++;
      }
      a.x += dx; a.y += dy;
      return true;
    },
    fakeTeleport(id,x,y) { Object.assign(actors.get(id), {x,y}); },
    fakeAction() {}, fakeSay() {}, fakeEmotion() {},
  };
  const market = { enter() {}, update() {}, stalls: [0,1,2,3,4], sign: String };
  crowd.attach({world, market});
  tick(); await Promise.resolve();
  for (; now < 60000; now += 300) tick();
  const shoppers = crowd.debug().people.filter(p => p.state === 'shopper');
  assert.equal(shoppers.length, 3);
  assert.ok(shoppers.every(p => !p.pet && !p.ride));
  assert.ok(visits >= 3);
  crowd.set(false);
  assert.equal(actors.size, 0);
  crowd.set(true);
});

// 启动素材服务后用 SA_MAP_URL=http://127.0.0.1:5180 node --test tests/plazas.mjs 检查实际地图。
test('集市和摊位从村内落点可达，不能隔着围栏摆在外围草地', {skip:!process.env.SA_MAP_URL}, async () => {
  const read = async path => (await fetch(process.env.SA_MAP_URL + '/api/' + path + '.json')).json();
  const {warps} = await read('floors');
  for (const [key,[cx,cy]] of Object.entries(plazas)) {
    const f = Number(key), {w,h,block,events} = await read('map/' + f);
    const open = (x,y) => x >= 0 && x < w && y >= 0 && y < h && !block[y*w+x];
    for (const [x,y,type] of events) if ([3,4,6,7,8].includes(type)) block[y*w+x] = 1;
    for (const [from,x,y] of warps) if (from === f) block[y*w+x] = 1;
    assert.ok(open(cx,cy), key);
    const region = new Set([cy*w+cx]);
    for (const i of region) {
      const x = i%w, y = Math.floor(i/w);
      for (const [u,v] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) if (open(u,v)) region.add(v*w+u);
    }
    for (const [dx,dy] of layout(f)) assert.ok(region.has((cy+dy)*w+cx+dx), key);
    const landings = warps.filter(e=>e[3]===f);
    if (landings.length) assert.ok(landings.some(([,,,,x,y])=>
      [[x,y],[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([u,v])=>region.has(v*w+u))), key);
  }
});

test('路人绕开围墙、传送门与占位，死角不做落点', async () => {
  const { World, DIRS } = await import('../src/world/world.ts');
  const block = Array(81).fill(0);
  const w = Object.assign(Object.create(World.prototype), {
    map: { w:9,h:9,block }, eventAt:new Map(), actors:new Map(),
  });
  for (let y=0;y<9;y++) block[9*y+4]=1;
  const left={x:2,y:4}, right={x:6,y:4};
  assert.equal(w.fakeRoute(left,right,true),-1);
  assert.equal(w.fakeOpen(3,0),false);
  assert.equal(w.fakeOpen(2,4),true);
  block[13]=0;
  w.eventAt.set(13,3);
  assert.equal(w.fakeRoute(left,right,true),-1);
  w.eventAt.clear();
  w.actors.set('stall',{gx:4,gy:1});
  assert.equal(w.fakeRoute(left,right),-1);
  w.actors.clear();
  for (let i=0;i<12 && (left.x!==6 || left.y!==4);i++) {
    const d=w.fakeRoute(left,right);
    assert(d>=0);
    left.x+=DIRS[d][0]; left.y+=DIRS[d][1];
    assert(!block[left.y*9+left.x]);
  }
  assert.deepEqual(left,right);
});

test('野外两人、洞窟一人显示战斗图标，村内不战斗', async t => {
  let tick, floor=1;
  t.mock.method(globalThis,'setInterval',fn=>{tick=fn;});
  t.mock.method(globalThis,'setTimeout',()=>0);
  const actors=new Map(), marks=new Set();
  const world={
    fakeView:()=>({floor,x:30,y:30,w:60,h:60}),
    fakeFloorKind:async()=>({kind:['','field','cave','town'][floor]}),
    fakeClear(){actors.clear(); marks.clear();}, fakeOpen:()=>true, fakeRoute:()=>0,
    fakeAdd(id,a){actors.set(id,a);return true;}, fakePos:id=>actors.get(id),
    fakeBattle(id,on){if(on) marks.add(id);else marks.delete(id);},
    fakeFace(){},fakeAction(){},fakeSay(){},fakeEmotion(){},fakeStep:()=>false,fakeTeleport(){},
  };
  crowd.attach({world,market:{enter(){},update(){},stalls:[]}});
  for (const expected of [2,1,0]) {
    tick(); await Promise.resolve(); tick();
    assert.equal(marks.size,expected);
    assert.equal(crowd.debug().people.filter(p=>p.state==='battle').length,expected);
    floor++;
  }
  crowd.set(false); crowd.set(true);
});
