import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { World, DIRS } = await import('../src/world/world.ts');

function scene(w, h, block = []) {
  const world = new World();
  world.map = { floor: 1, w, h, block };
  world.self = { gx: 0, gy: 0 };
  return world;
}

// 用逐轮松弛做小图上的独立校验。点地按用时，带路按步数，传送格只能作为终点。
function shortest(world, target, timed) {
  const { w, h, block } = world.map;
  const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !block[y * w + x];
  const cost = Array(w * h).fill(Infinity);
  cost[0] = 0;
  let changed = true;
  while (changed) {
    changed = false;
    for (let k = 0; k < cost.length; k++) {
      if (!Number.isFinite(cost[k])) continue;
      const x = k % w, y = Math.floor(k / w);
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy, dest = ny * w + nx;
        if (!open(nx, ny) || (dx && dy && (!open(x, ny) || !open(nx, y)))) continue;
        if (dest !== target && [3, 6, 7, 8].includes(world.eventAt.get(dest))) continue;
        const c = cost[k] + (timed ? (dx && dy ? 220 : 156) : 1);
        if (c >= cost[dest]) continue;
        cost[dest] = c;
        changed = true;
      }
    }
  }
  return cost[target];
}

test('随机带墙角和传送格的小图，多次选目标的最短时间和最少步数都与独立算法相符', () => {
  let seed = 4281;
  const rand = n => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let i = 0; i < 200; i++) {
    const w = 3 + rand(8), h = 3 + rand(8), size = w * h;
    const block = Array.from({ length: size }, () => +(rand(4) === 0));
    const world = scene(w, h, block);
    const targets = Array.from({ length: 6 }, () => 1 + rand(size - 1));
    for (const k of [0, ...targets]) block[k] = 0;
    for (const ev of [1, 3, 6, 7, 8]) world.eventAt.set(1 + rand(size - 1), ev);
    const find = world.pathsFrom(0, 0);
    for (const k of targets) {
      for (const timed of [true, false]) {
        const steps = timed ? find(k % w, Math.floor(k / w)) : world.farPath(new Set([k]));
        let x = 0, y = 0, cost = 0;
        for (const d of steps ?? []) {
          const [dx, dy] = DIRS[d];
          assert.ok(world.canStep(x, y, d));
          x += dx; y += dy;
          if (y * w + x !== k) assert.ok(![3, 6, 7, 8].includes(world.eventAt.get(y * w + x)));
          cost += timed ? (dx && dy ? 220 : 156) : 1;
        }
        if (steps?.length) assert.equal(y * w + x, k);
        assert.equal(steps?.length ? cost : Infinity, shortest(world, k, timed), '样本 ' + i);
      }
    }
  }
});

test('窄路能穿过队友、其他玩家和装饰路人，不能穿过守卫或传送格', () => {
  const w = scene(5, 1);
  const add = (id, x, kind) => w.actors.set(id, { gx: x, gy: 0, data: { kind }, root: { visible: true } });
  add('mate', 1, 1); add('crowd1', 2, 2); add('player', 3, 1);
  w.party = ['self', 'mate'];
  assert.deepEqual(w.pathsFrom(0, 0)(4, 0), [2, 2, 2, 2]);
  add('guard', 2, 2);
  assert.deepEqual(w.pathsFrom(0, 0)(4, 0), []);
  w.actors.get('guard').root.visible = false;
  w.eventAt.set(2, 3);
  const find = w.pathsFrom(0, 0);
  assert.deepEqual(find(2, 0), [2, 2]);
  assert.deepEqual(find(4, 0), []);
  assert.equal(w.farPath(new Set()), null);
  assert.deepEqual(w.farPath(new Set([0])), []);
});

test('优先无关卡路线，保留所有同向入口，换目标重新计算，落脚点不能穿过出口', async t => {
  const w = scene(6, 1);
  const warps = [
    [1, 1, 0, 3, 0, 0, 0, 1], [1, 2, 0, 2, 1, 0, 0, 0],
    [1, 4, 0, 2, 2, 0, 0, 0], [2, 3, 0, 3, 0, 0, '通行'],
    [1, 3, 0, 4, 0, 0, 0, 1], [4, 2, 0, 1, 5, 0, 0, 0],
  ];
  const req = t.mock.method(globalThis, 'fetch', async () => ({ json: async () => ({ warps, names: {} }) }));
  await Promise.all([w.loadFloors(), w.loadFloors()]);
  assert.equal(req.mock.callCount(), 1);
  assert.equal(w.navSays.get('2,3,0'), '通行');
  w.goal = { floor: 3 };
  assert.deepEqual(w.goalDoors(), { next: 2, tiles: [[2, 0], [4, 0]] });
  w.goal.floor = 4;
  assert.deepEqual(w.goalDoors(), { next: 4, tiles: [[3, 0]] });
  w.goal.floor = 5;
  assert.equal(w.goalDoors(), null);
  const here = w.floodRegion();
  assert.deepEqual([...here], ['0,0', '1,0']);
  assert.equal(w.routeStep(3, here), null);
  assert.deepEqual(w.routeStep(3, here, true, true), warps[0]);
});

test('同图隔山时走通往目标区域的通路，不从近处山洞原路返回', () => {
  const w = scene(12, 2, Array.from({length:24}, (_,i) => +(i % 12 === 5)));
  w.floors = { names: {}, warps: [
    [1,1,0,2,0,0], [2,0,0,1,0,0],
    [1,3,0,3,0,0], [3,1,0,4,0,0], [4,1,0,1,8,0],
  ] };
  w.nav = { floor:1, x:10, y:0, label:'西北' };
  w.navAt = -1000;
  w.navStep();
  assert.ok(w.navGoalRegion.has('8,0'));
  assert.deepEqual(w.routeStep(1, w.floodRegion()), w.floors.warps[2]);
  w.map = {floor:3,w:3,h:1,block:[]};
  assert.deepEqual(w.routeStep(1, w.floodRegion()), w.floors.warps[3]);
});
