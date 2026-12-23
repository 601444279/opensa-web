import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
globalThis.requestAnimationFrame = () => 0;
const { World } = await import('../src/world/world.ts');

function createWorld(w = 30, h = 30, block = Array(w * h).fill(0)) {
  const world = new World();
  world.app = { screen: { width: 800, height: 600 } };
  world.map = { floor: 1000, w, h, tiles: [], objs: [], block, gfx: {} };
  world.selfName = '主角';
  world.setObjects([{ id: 'me', name: '主角', kind: 1, x: 10, y: 10, dir: 2, gfx: 0 }]);
  world.self.root.visible = true;
  world.zoom = 1;
  world.scene.scale.set(1);
  // 镜头对准主角当前位置
  const center = () => {
    world.scene.position.set(400 - world.self.root.x, 300 - world.self.root.y);
  };
  center();
  return { world, center };
}

test('按住鼠标左键跟随指针方向持续走路，放开后当前步落地即停，脚下死区不抖动', t => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const { world } = createWorld();
  const walked = [];
  world.onWalk = (x, y, d) => walked.push([x, y, d]);

  // 指针在屏幕正右方（方向 3: dx=+1, dy=+1）
  world.beginHoldWalk(1, 520, 300, now);
  now += 200;
  world.stepClock = 300;
  world.tick(16);
  assert.deepEqual(walked, [[10, 10, 3]]);
  assert.equal(world.self.gx, 11);
  assert.equal(world.self.gy, 11);

  // 走完第 1 步（STEP_MS = 220），把指针挪到屏幕正下方（方向 5: dx=-1, dy=+1）
  now += 230;
  world.updateHoldWalk(1, 400, 420, 1);
  world.tick(230);
  // 第 1 步落地，同一帧可以发出下一步
  assert.deepEqual(walked, [[10, 10, 3], [11, 11, 5]]);
  now += 16;
  world.tick(16);
  assert.deepEqual(walked, [[10, 10, 3], [11, 11, 5]]);
  assert.equal(world.self.gx, 10);
  assert.equal(world.self.gy, 12);

  // 松开左键：正在走的第 2 步平滑走完，不再发起第 3 步
  world.endHoldWalk(1);
  now += 230;
  world.tick(230);
  now += 230;
  world.tick(230);
  assert.equal(walked.length, 2);
  assert.equal(world.self.gx, 10);
  assert.equal(world.self.gy, 12);

  // 指针停在主角脚下死区内不发起行走
  world.beginHoldWalk(2, 405, 305, now);
  now += 200;
  world.tick(16);
  assert.equal(walked.length, 2);
});

test('按住拖动立即切换持续走路，且指针移出窗外松开（buttons=0）时立即停止', t => {
  let now = 2000;
  t.mock.method(performance, 'now', () => now);
  const { world } = createWorld();
  const walked = [];
  world.onWalk = (x, y, d) => walked.push([x, y, d]);

  // 模拟先单击远点产生多步路径，再立刻拖动超过阈值
  world.walkTo(15, 15);
  assert.equal(world.path.length, 5);
  world.beginHoldWalk(3, 520, 300, now);
  world.updateHoldWalk(3, 400, 180, 1); // 拖到屏幕正上方（方向 1）
  assert.equal(world.holdWalk.active, true);
  assert.equal(world.path.length, 0);

  world.stepClock = 300;
  world.tick(16);
  assert.deepEqual(walked, [[10, 10, 1]]);

  // 鼠标在窗口外松开，收到 buttons=0 的 pointermove
  world.updateHoldWalk(3, 400, 180, 0);
  assert.equal(world.holdWalk, null);
  world.tick(230);
  world.tick(230);
  assert.equal(walked.length, 1);
});

test('单击地面保留完整寻路，不被按住机制覆盖；点中 NPC 保留交互且不触发按住走路', t => {
  let now = 3000;
  t.mock.method(performance, 'now', () => now);
  const { world } = createWorld();
  // 模拟 scene.toLocal（不依赖 Pixi 渲染树更新）
  world.scene.toLocal = pt => ({ x: pt.x - world.scene.x, y: pt.y - world.scene.y });

  // 1. 单击远处 (14, 10)：iso(14, 10) - iso(10, 10) = (128, -96) -> 屏幕 (528, 204)
  assert.equal(world.handleTap({ x: 528, y: 204 }), true);
  const expectedPath = [...world.path];
  assert.equal(expectedPath.length, 4);
  world.beginHoldWalk(4, 528, 204, now);
  // 60ms 后松开（单击），不清空路径
  now += 60;
  world.endHoldWalk(4);
  assert.deepEqual(world.path, expectedPath);

  // 2. 点中 NPC：handleTap 返回 false，保留 pendingTalk，不启动按住走路
  const npc = {
    gx: 12, gy: 10,
    root: { visible: true, zIndex: 0 },
    data: { id: 'npc1', kind: 2, name: '村长' },
    hitBody: () => 2, hitLabel: () => false, distTo: () => 0,
  };
  world.actors.set('npc1', npc);
  assert.equal(world.handleTap({ x: 464, y: 252 }), false);
  assert.equal(world.pendingTalk, npc);
  assert.equal(world.holdWalk, null);
  assert.equal(world.path.length, 1);
});

test('进战斗（frozen / stopWalking）、失焦、踩传送格和切图均停止按住走路，结束后不自动续走', async t => {
  let now = 4000;
  t.mock.method(performance, 'now', () => now);
  const { world } = createWorld();
  const walked = [];
  world.onWalk = (x, y, d) => walked.push([x, y, d]);

  // 1. 进战斗：frozen + stopWalking
  world.beginHoldWalk(5, 520, 300, now);
  now += 200;
  world.tick(16);
  assert.equal(world.holdWalk.active, true);
  world.frozen = true;
  world.stopWalking();
  assert.equal(world.holdWalk, null);
  world.frozen = false;
  world.tick(250);
  world.tick(250);
  const countAfterBattle = walked.length;
  world.tick(250);
  assert.equal(walked.length, countAfterBattle);

  // 2. 仅 frozen=true（如突然弹对话框）也会自动结束按住走路
  world.beginHoldWalk(6, 520, 300, now);
  now += 200;
  world.frozen = true;
  world.tick(16);
  assert.equal(world.holdWalk, null);
  world.frozen = false;

  // 3. 踩上传送格停止按住走路
  const warped = [];
  world.onWarp = (ev, x, y) => warped.push([ev, x, y]);
  const nx = world.self.gx + 1, ny = world.self.gy + 1;
  world.eventAt.set(ny * world.map.w + nx, 3);
  world.beginHoldWalk(7, 520, 300, now);
  now += 200;
  world.stepClock = 300;
  world.tick(16); // 迈向传送格
  world.tick(250); // 落地
  world.tick(16); // 触发传送格检测
  assert.deepEqual(warped, [[3, nx, ny]]);
  assert.equal(world.holdWalk, null);

  // 4. 切图（setSelf changedMap）立即清除按住走路
  world.warpWaitUntil = 0;
  world.fade = { classList: { add() {}, remove() {}, toggle() {} } };
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    headers: new Headers(),
    json: async () => ({ floor: 2000, w: 20, h: 20, tiles: [], objs: [], block: [], gfx: {} }),
  }));
  world.beginHoldWalk(8, 520, 300, now);
  assert.ok(world.holdWalk);
  const p = world.setSelf({ floor: 2000, x: 5, y: 5, mapW: 20, mapH: 20 });
  assert.equal(world.holdWalk, null);
  await p;
});
