import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { port: '5280' };
globalThis.window = { setInterval };

const { World, isPartyPointSafe, isPartyPathClear } = await import('../src/world/world.ts');

const iso = (gx, gy) => ({ x: (gx + gy) * 32, y: (gy - gx) * 24 });

function makeGridMap(w, h, blockedSet, floor = 100) {
  const tiles = new Array(w * h).fill(101);
  const block = new Array(w * h).fill(0);
  for (const key of blockedSet) {
    const [x, y] = key.split(',').map(Number);
    if (x >= 0 && y >= 0 && x < w && y < h) block[y * w + x] = 1;
  }
  return { floor, w, h, tiles, objs: new Array(w * h).fill(0), block, gfx: {} };
}

function makeFakeActor(id, gx, gy) {
  const p = iso(gx, gy);
  const actor = {
    data: { id, kind: 1, name: id, x: gx, y: gy, dir: 0, gfx: 100001 },
    gx,
    gy,
    dir: 0,
    moving: false,
    linger: 0,
    offsetX: 0,
    offsetY: 0,
    nameHeight: 60,
    root: { x: p.x, y: p.y, visible: true, destroyed: false, zIndex: p.y },
    get walking() { return this.moving || this.linger > 0; },
    spread(dx, dy, dt) {
      if (dx === this.offsetX && dy === this.offsetY) return;
      const baseX = this.root.x - this.offsetX;
      const baseY = this.root.y - this.offsetY;
      const approach = (a, b) => (Math.abs(b - a) < 0.5 ? b : a + (b - a) * (1 - Math.exp(-dt / 65)));
      this.offsetX = approach(this.offsetX, dx);
      this.offsetY = approach(this.offsetY, dy);
      this.root.x = baseX + this.offsetX;
      this.root.y = baseY + this.offsetY;
    },
    stepTo(nx, ny, dir) {
      this.gx = nx;
      this.gy = ny;
      this.dir = dir & 7;
      const np = iso(nx, ny);
      this.root.x = np.x + this.offsetX;
      this.root.y = np.y + this.offsetY;
      this.moving = true;
    },
    face(dir) { this.dir = dir & 7; },
    teleport(nx, ny) {
      this.offsetX = 0;
      this.offsetY = 0;
      this.linger = 0;
      this.gx = nx;
      this.gy = ny;
      this.moving = false;
      const np = iso(nx, ny);
      this.root.x = np.x;
      this.root.y = np.y;
    },
  };
  return actor;
}

function makeFakeWorld(map, actorsList, partyIds) {
  const actors = new Map(actorsList.map(a => [a.data.id, a]));
  return Object.assign(Object.create(World.prototype), {
    app: { screen: { width: 1280, height: 720 } },
    zoom: 1,
    map,
    switching: false,
    actors,
    self: actors.get(partyIds[0]) ?? null,
    party: [...partyIds],
    predictedSteps: [],
    partyTail: [],
    path: [],
    marker: { visible: false },
    pendingTalk: null,
    endHoldWalk() {},
    onFollowStep() {},
    redrawMapIfNeeded() {},
    checkTone() {},
    reportPos() {},
  });
}

test('防穿墙：半格贴墙与隔墙对面空地均被拦截，不斜穿墙角', () => {
  // 20x20 地图，中间 x=10 是一堵 1 格薄墙，两侧都是空地
  const blocked = new Set();
  for (let y = 0; y < 20; y++) blocked.add(`10,${y}`);
  const walkable = (gx, gy) => gx >= 0 && gy >= 0 && gx < 20 && gy < 20 && !blocked.has(`${gx},${gy}`);

  // 整数格中心 (9,10) 安全
  const p9 = iso(9, 10);
  assert.equal(isPartyPointSafe(p9.x, p9.y, walkable), true);

  // 紧贴墙边 (9.4, 10) 会触碰到 (10,10)，必须拦截
  const edge = iso(9.4, 10);
  assert.equal(isPartyPointSafe(edge.x, edge.y, walkable), false);

  // 从墙左侧 (9,10) 到墙右侧 (11,10) 的直线必须拦截
  const p11 = iso(11, 10);
  assert.equal(isPartyPathClear(p9.x, p9.y, p11.x, p11.y, walkable), false);

  // 墙角斜穿测试：仅 (5,5) 与 (6,6) 可走，(6,5) 和 (5,6) 均为墙
  const cornerWalk = (gx, gy) => (gx === 5 && gy === 5) || (gx === 6 && gy === 6);
  const c0 = iso(5, 5), c1 = iso(6, 6);
  assert.equal(isPartyPathClear(c0.x, c0.y, c1.x, c1.y, cornerWalk), false);
});

test('过图不错位：跨图切换期间不排队，同图传送与大跨度同步清零残留偏移', () => {
  const openMap = makeGridMap(30, 30, new Set(), 100);
  const leader = makeFakeActor('p0', 10, 10);
  const mate = makeFakeActor('p1', 10, 10);
  const world = makeFakeWorld(openMap, [leader, mate], ['p0', 'p1']);

  // 开阔地停步排队，确认 mate 获得非零视觉偏移，但真实坐标 gx/gy 不变
  for (let i = 0; i < 20; i++) world.spreadParty(50);
  assert.ok(mate.offsetX !== 0 || mate.offsetY !== 0);
  assert.equal(mate.gx, 10);
  assert.equal(mate.gy, 10);

  // 1) 同图 placeSelf 传送后，残留偏移必须清零
  world.placeSelf(20, 20, 2);
  assert.equal(mate.offsetX, 0);
  assert.equal(mate.offsetY, 0);
  assert.equal(leader.gx, 20);
  assert.equal(leader.gy, 20);

  // 再次排队后，模拟跨图 switching=true 期间 spreadParty 不应再写入偏移
  mate.teleport(20, 20);
  world.switching = true;
  world.spreadParty(100);
  assert.equal(mate.offsetX, 0);
  assert.equal(mate.offsetY, 0);
  world.switching = false;

  // 2) 队员视角下，队长发生大跨度同步（距离 > 1 格）直接 teleport 且清零偏移，不触发旧坐标 followChain
  world.self = mate;
  for (let i = 0; i < 10; i++) world.spreadParty(50);
  assert.ok(leader.offsetX !== 0 || leader.offsetY !== 0);
  world.applyAction({ id: 'p0', action: 1, x: 5, y: 5, dir: 3 });
  assert.equal(leader.gx, 5);
  assert.equal(leader.gy, 5);
  assert.equal(leader.offsetX, 0);
  assert.equal(leader.offsetY, 0);
  assert.equal(mate.gx, 20); // 未被旧坐标拉扯
  assert.equal(mate.gy, 20);
});

test('不影响实际服务器坐标：视觉排队与跟随只改 offset，不篡改 gx/gy 与 onFollowStep', () => {
  const openMap = makeGridMap(30, 30, new Set(), 100);
  const leader = makeFakeActor('p0', 10, 10);
  const mate1 = makeFakeActor('p1', 9, 10);
  const mate2 = makeFakeActor('p2', 8, 10);
  const world = makeFakeWorld(openMap, [leader, mate1, mate2], ['p0', 'p1', 'p2']);

  const reported = [];
  world.self = mate1;
  world.onFollowStep = (x, y) => reported.push([x, y]);

  // 停步排队多帧
  for (let i = 0; i < 25; i++) world.spreadParty(50);
  // 所有成员的逻辑坐标严格未变
  assert.deepEqual([leader.gx, leader.gy], [10, 10]);
  assert.deepEqual([mate1.gx, mate1.gy], [9, 10]);
  assert.deepEqual([mate2.gx, mate2.gy], [8, 10]);

  // 队长走一步 (10,10) -> (11,10)，队员按原版规则依次跟上
  world.applyAction({ id: 'p0', action: 1, x: 11, y: 10, dir: 2 });
  assert.deepEqual([leader.gx, leader.gy], [11, 10]);
  assert.deepEqual([mate1.gx, mate1.gy], [10, 10]);
  assert.deepEqual([mate2.gx, mate2.gy], [9, 10]);
  assert.deepEqual(reported, [[10, 10]]);
});

test('黑色边墙保持在坐骑背后，普通前景物件仍正常遮挡', () => {
  const w = new World();
  w.actors.set('a', {root:{visible:true,x:0,y:0,zIndex:0}});
  w.parts = [5831, 123].map(bmp => ({s:{bmp,zIndex:-1e7},gx:0,gy:1,sx:32,sy:24,ax:1,ay:1,pt:0,hit:0,base:10}));
  w.sortParts();
  assert.ok(w.parts[0].s.zIndex < 0);
  assert.ok(w.parts[1].s.zIndex > 0);
});
