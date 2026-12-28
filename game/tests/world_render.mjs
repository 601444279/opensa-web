import assert from 'node:assert/strict';
import test from 'node:test';
import { Assets, Texture } from 'pixi.js';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { World } = await import('../src/world/world.ts');

function scene(bmp, size) {
  const w = new World();
  w.app = { screen: { width: 1280, height: 720 } };
  w.map = { w: size, h: size, tiles: Array(size * size).fill(100), block: [], objs: [],
    gfx: { 100: { bmp, w: 96, h: 80, ox: -48, oy: -60 } } };
  return w;
}

test('刷新伙伴名字时保留木牌上的摊位广告和深色字', t => {
  t.mock.method(Assets, 'load', async () => Texture.WHITE);
  const w = scene(501, 120);
  const sign = '『石币』尝尝本村特产';
  w.fakeAdd('crowd1', { x: 2, y: 2, gfx: 0, dir: 4, name: '草原王子', sign });
  w.refreshCompanionLabels();
  const label = w.actors.get('crowd1').label;
  assert.equal(label.text, sign);
  assert.equal(label.style.fill, 0x412716);
});

test('走动只补新地砖，原图顺序不变，换图不复用旧地面', async t => {
  t.mock.method(Assets, 'load', async () => Texture.WHITE);
  const w = scene(501, 120);
  w.redrawMapIfNeeded(60, 60);
  await Promise.all(w.drawLoads);
  const old = new Set(w.ground.children);
  w.redrawMapIfNeeded(68, 60);
  const side = w.drawnRadius * 2 + 1;
  assert.equal(w.ground.children.filter(s => old.has(s)).length, side * (side - 8));
  assert.equal([...old].filter(s => s.destroyed).length, side * 8);
  const positions = [];
  for (let y = 60 - w.drawnRadius; y <= 60 + w.drawnRadius; y++)
    for (let x = 68 + w.drawnRadius; x >= 68 - w.drawnRadius; x--)
      positions.push([(x + y) * 32 - 48, (y - x) * 24 - 60]);
  assert.deepEqual(w.ground.children.map(s => [s.x, s.y]), positions);
  const previous = [...w.ground.children];
  w.drawnAt = null;
  w.redrawMapIfNeeded(68, 60);
  assert.ok(previous.every(s => s.destroyed));
});

test('移动、缩放、窗口变宽时，所有与画面相交的地砖都可见', async t => {
  t.mock.method(Assets, 'load', async () => Texture.WHITE);
  const w = scene(502, 120);
  for (const zoom of [1.5, 0.75, 3]) {
    w.zoom = zoom;
    for (const width of [1280, 1920]) {
      w.app.screen.width = width;
      w.redrawMapIfNeeded(60, 60);
      await Promise.all(w.drawLoads);
      for (let step = -7; step <= 7; step++) {
        w.scene.position.set(width / 2 - (120 + step) * 32 * zoom, 360 + step * 24 * zoom);
        w.cullGround();
        let hidden = 0;
        for (const s of w.ground.children) {
          if (s.visible) continue;
          hidden++;
          const x = w.scene.x + s.x * zoom, y = w.scene.y + s.y * zoom;
          assert.ok(x > width || y > 720 || x + s.width * zoom < 0 || y + s.height * zoom < 0);
        }
        assert.ok(hidden > 0);
      }
    }
  }
});

test('切画质后迟到的旧图不能覆盖新图，旧请求失败也不能卸载新图', async t => {
  const jobs = [];
  t.mock.method(Assets, 'load', ({src}) => new Promise((resolve, reject) => jobs.push({src, resolve, reject})));
  const unload = t.mock.method(Assets, 'unload', async () => {});
  for (const fail of [false, true]) {
    const w = scene(fail ? 504 : 503, 1);
    w.selfPos = {x: 0, y: 0};
    w.redrawMapIfNeeded(0, 0);
    const pending = w.drawLoads;
    w.setHd(!w.hd);
    const [old, current] = jobs.splice(0);
    assert.notEqual(old.src, current.src);
    current.resolve(Texture.WHITE);
    await Promise.all(w.drawLoads);
    if (fail) old.reject(new Error('旧图超时'));
    else old.resolve(new Texture());
    await Promise.all(pending);
    w.drawnAt = null;
    w.redrawMapIfNeeded(0, 0);
    assert.equal(w.ground.children[0].texture, Texture.WHITE);
    assert.equal(unload.mock.callCount(), 0);
  }
});

test('从远景拉近或缩小窗口，地砖范围和首次以相同视口绘制时一致', async t => {
  t.mock.method(Assets, 'load', async () => Texture.WHITE);
  const w = scene(505, 128);
  const visible = async (world, zoom, width) => {
    world.zoom = zoom;
    world.app.screen.width = width;
    world.redrawMapIfNeeded(64, 64);
    world.scene.position.set(width / 2 - 128 * 32 * zoom, 360);
    world.cullGround();
    await Promise.all(world.drawLoads);
    return [...world.tiles].filter(([, s]) => s.visible).map(([k, s]) => [k, s.width, s.height, s.texture === Texture.WHITE]);
  };
  const far = await visible(w, 0.75, 1920);
  for (const [z, width] of [[3, 1920], [3, 960], [1.5, 1280]]) {
    const after = await visible(w, z, width);
    assert.ok(after.length < far.length);
    assert.deepEqual(after, await visible(scene(505, 128), z, width));
  }
  assert.deepEqual(await visible(w, 0.75, 1920), far);
});

test('相同地砖请求只发一次，失败后站在原地也能补齐', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const load = t.mock.method(Assets, 'load', async () => {
    if (!now) throw Error('断线');
    return Texture.WHITE;
  });
  const w = scene(506, 3);
  w.redrawMapIfNeeded(1, 1);
  await Promise.all(w.drawLoads);
  assert.equal(load.mock.callCount(), 1);
  assert.ok(w.ground.children.every(s => s.texture === Texture.EMPTY));
  now = 4000;
  w.trimTextures();
  w.cullGround({x:64, y:0});
  await Promise.all(w.drawLoads);
  assert.equal(load.mock.callCount(), 2);
  assert.ok(w.ground.children.every(s => s.texture === Texture.WHITE));
});

test('5 楼到 6 楼立刻折返，迟到的地图、黑幕回调不能覆盖最新楼层或清空自己', async t => {
  const w = new World();
  const jobs = [], frames = [], classes = new Set();
  w.app = { screen: { width: 640, height: 480 } };
  w.fade = { classList: {
    add: c => classes.add(c), remove: c => classes.delete(c),
    toggle: (c, on) => on ? classes.add(c) : classes.delete(c),
  } };
  t.mock.method(globalThis, 'fetch', url => {
    const job = Promise.withResolvers();
    jobs.push({ url, ...job });
    return job.promise;
  });
  t.mock.method(globalThis, 'setTimeout', fn => queueMicrotask(fn));
  globalThis.requestAnimationFrame = fn => frames.push(fn);
  t.after(() => { delete globalThis.requestAnimationFrame; });
  const enter = floor => w.setSelf({ floor, x: 0, y: 0, mapW: 2, mapH: 2 });
  const reply = (n, floor) => {
    assert.equal(jobs[n].url, '/api/map/' + floor + '.json');
    jobs[n].resolve({ ok: true, headers: new Headers(), json: async () => ({
      floor, w: 2, h: 2, tiles: [], objs: [], block: [], gfx: {}, events: [[0, 1, 3], [1, 1, 6]],
    }) });
  };
  const first = enter(5);
  reply(0, 5);
  await first;
  await new Promise(setImmediate);
  const stale = enter(6);
  frames.shift()();
  assert.ok(classes.has('on'));
  const current = enter(5);
  w.setMapEvents({ floor: 5, x1: 0, y1: 1, x2: 2, events: [0, 7] });
  w.self = { gx: 0, gy: 0 };
  const me = w.self;
  await enter(5);
  assert.equal(jobs.length, 3);
  reply(2, 5);
  await current;
  reply(1, 6);
  await stale;
  await new Promise(setImmediate);
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(w.self, me);
  assert.equal(w.map.floor, 5);
  assert.equal(w.switching, false);
  assert.deepEqual([...w.eventAt], [[3, 7]]);
  assert.equal(classes.size, 0);
});

test('镜头移远后才加载的地砖不占当前视野，折返能立即复用', async t => {
  const job = Promise.withResolvers();
  const calls = t.mock.method(Assets, 'load', () => job.promise);
  const w = scene(507, 1);
  w.redrawMapIfNeeded(0, 0);
  w.cullGround({ x: 3000, y: 0 });
  job.resolve(Texture.WHITE);
  await Promise.all(w.drawLoads);
  const tile = w.tiles.get(0);
  assert.equal(tile.texture, Texture.EMPTY);
  w.cullGround({ x: 0, y: 0 });
  assert.equal(tile.texture, Texture.WHITE);
  assert.equal(calls.mock.callCount(), 1);
});

test('折返先核对地图版本，有更新用新图，未提供版本的素材服务仍能用', async t => {
  const w = new World();
  let version = '"1"';
  const req = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (version && init.headers?.['If-None-Match'] === version) return new Response(null, { status: 304 });
    return Response.json({ url, version }, { headers: version ? { ETag: version } : {} });
  });
  const read = floor => w.loadMap(floor, w.mapToken);
  const first = await read(1);
  await read(2);
  assert.equal(await read(1), first);
  assert.equal(req.mock.callCount(), 3);
  version = '"2"';
  assert.equal((await read(1)).version, version);
  await read(3);
  const other = await read(2);
  assert.equal(other.url, '/api/map/2.json');
  assert.equal(req.mock.calls.at(-1).arguments[1].headers, undefined);
  version = null;
  const oldServer = await read(2);
  assert.deepEqual(await read(2), oldServer);
  assert.equal(req.mock.calls.at(-1).arguments[1].headers, undefined);
});

test('人物在屏外仍挡路，气泡或动作露出边缘的当帧要恢复绘制', () => {
  const w = scene(508, 4);
  w.scene.scale.set(2);
  const bounds = { minX: -8, minY: -8, maxX: 8, maxY: 8 };
  const root = { x: 720, y: 100, visible: true, renderable: true, getLocalBounds: () => bounds };
  w.actors.set('guard', { gx: 2, gy: 1, data: { kind: 2 }, root });
  w.cullActors();
  assert.equal(root.renderable, false);
  assert.equal(w.npcAt(2, 1), true);
  w.dirty = false;
  w.cullActors();
  assert.equal(w.dirty, false);
  bounds.minX = -90;
  w.cullActors();
  assert.equal(root.renderable, true);
  assert.equal(w.dirty, true);
  bounds.minX = -8;
  w.cullActors();
  assert.equal(root.renderable, false);
  w.scene.x = -200;
  w.cullActors();
  assert.equal(root.renderable, true);
  root.visible = false;
  w.cullActors();
  assert.equal(w.npcAt(2, 1), false);
});

test('换造型和离场后丢弃迟到的动作，队友按方向预取，主角可随时转身', async t => {
  const fetches = new Map(), bitmaps = [];
  t.mock.method(globalThis, 'fetch', url => {
    const job = Promise.withResolvers();
    fetches.set(Number(url.match(/(\d+)\.json/)[1]), job);
    return job.promise;
  });
  t.mock.method(Assets, 'load', async ({src}) => {
    bitmaps.push(Number(src.match(/(\d+)\.png/)[1]));
    return Texture.WHITE;
  });
  const w = new World();
  w.selfName = '主角';
  const person = (name, gfx) => ({id: name, name, kind: 1, x: 1, y: 1, dir: 0, gfx});
  w.setObjects([person('主角', 712), person('队友', 713), person('离场', 714)]);
  w.setObjects([person('队友', 715)]);
  w.removeObjects(['离场']);
  for (const spr of [715, 714, 713, 712]) {
    const actions = {};
    for (const no of [3, 4]) {
      actions[no] = {};
      for (let d = 0; d < 8; d++) {
        const bmp = spr * 100 + no * 10 + d;
        actions[no][d] = { time: 500, frames: [{ bmp, w: 30, h: 30, dx: 0, dy: 0, ox: -15, oy: -30 }] };
      }
    }
    fetches.get(spr).resolve(Response.json({spr, actions}));
  }
  await new Promise(setImmediate);
  const other = w.actors.get('队友');
  assert.equal(other.spr.spr, 715);
  assert.equal(w.actors.has('离场'), false);
  assert.equal(bitmaps.filter(n => Math.floor(n / 100) === 712).length, 16);
  assert.deepEqual(bitmaps.filter(n => n >= 71300), [71533, 71543]);
  other.face(7);
  w.self.face(7);
  assert.deepEqual(bitmaps.slice(18), [71532, 71542]);
  await new Promise(setImmediate);
  other.update(16);
  assert.equal(other.shownBmp, 71532);
});

test('五人同格和八方向跟随保持单列一步半间距，退队恢复真实位置',()=>{
  for(const [dx,dy] of [[0,0],[1,0],[-1,0],[1,-1],[1,1],[0,1],[0,-1],[-1,1],[-1,-1]]){
    const w=scene(501,120);
    w.app.screen={width:740,height:500};
    const ids=['a','b','c','d','e'];
    w.selfName='a';
    w.setObjects(ids.map((id,i)=>({id,name:id,kind:1,x:20+i*dx,y:20+i*dy,dir:1,gfx:0})));
    for(const a of w.actors.values()) a.root.visible=true;
    w.setParty(ids);
    w.spreadParty(Infinity);
    const actors=[...w.actors.values()];
    assert.equal(actors[0].root.x,1280);
    for(const [i,a] of actors.entries()){
      assert.equal(a.gx,20+i*dx);
      assert.equal(a.gy,20+i*dy);
      const [x,y] = dx || dy ? [dx,dy] : [-1,1];
      assert.deepEqual([a.root.x,a.root.y],[1280+48*i*(x+y),0+36*i*(y-x)]);
      for(const b of actors.slice(0,i)) assert.ok(Math.hypot(a.root.x-b.root.x,a.root.y-b.root.y)>=60);
    }
    w.setParty([]);
    for(const a of actors) assert.deepEqual([a.root.x,a.root.y],[(a.gx+a.gy)*32,(a.gy-a.gx)*24]);
  }
});

test('队长拐弯后按走过的格子拉开间距，真实坐标仍跟前一人',()=>{
  const w=scene(501,120), ids=['a','b','c','d','e'];
  w.selfName='a';
  w.setObjects(ids.map((id,i)=>({id,name:id,kind:1,x:20-i,y:20,dir:2,gfx:0})));
  w.setParty(ids);
  for(let i=0;i<5;i++){
    w.self.stepTo(20,21+i,4);
    w.followChain(20,20+i);
    if(i===2){
      for(const a of w.actors.values()) a.update(1000);
      for(let frame=0;frame<60;frame++) w.spreadParty(16);
      // 队首已转弯，队尾仍在上一段路，停稳也不换位。
      const positions=[...w.actors.values()].map(a=>[a.root.x,a.root.y]);
      assert.deepEqual(positions,[[20,23],[20,21.5],[20,20],[18.5,20],[17,20]].map(([x,y])=>[(x+y)*32,(y-x)*24]));
    }
    for(const a of w.actors.values()) a.update(1000);
    w.spreadParty(Infinity);
  }
  for(const [i,a] of [...w.actors.values()].entries()){
    assert.deepEqual([a.gx,a.gy],[20,25-i]);
    const x=Math.min(20,25-1.5*i), y=Math.max(20,25-1.5*i);
    assert.deepEqual([a.root.x,a.root.y],[(x+y)*32,(y-x)*24]);
  }
});

test('队长碰墙被拉回时，队友退回预测前的位置',()=>{
  const w=scene(501,120);
  w.selfName='a';
  w.setObjects(['a','b','c'].map((id,i)=>({id,name:id,kind:1,x:92-i,y:99,dir:2,gfx:0})));
  w.setParty(['a','b','c']);
  w.self.stepTo(93,99,2);
  w.followChain(92,99);
  w.applyAction({id:'a',action:31,x:92,y:99,dir:2});
  assert.deepEqual([...w.actors.values()].map(a=>a.gx),[92,91,90]);
});

test('碰撞纠正迟到两步或中途折返时，恢复仍在场的队友',()=>{
  for(const dest of [94,92]){
    const w=scene(501,120);
    w.selfName='a';
    w.setObjects(['a','b','c'].map((id,i)=>({id,name:id,kind:1,x:92-i,y:99,dir:2,gfx:0})));
    w.setParty(['a','b','c']);
    w.self.stepTo(93,99,2);
    w.followChain(92,99);
    w.self.stepTo(dest,99,dest===94?2:6);
    w.followChain(93,99);
    w.removeObjects(['c']);
    w.applyAction({id:'a',action:31,x:92,y:99,dir:2});
    assert.deepEqual([...w.actors.values()].map(a=>a.gx),[92,91]);
  }
});

test('刚过图五人同格，静止和展开途中均避开黑边、墙和地图外',()=>{
  for(const edge of ['black','wall','bounds']){
    const w=scene(501,40), ids=['a','b','c','d','e'];
    w.map.block=Array(1600).fill(0);
    const y=edge==='bounds'?38:20;
    if(edge==='black') w.map.tiles.fill(0,22*40);
    if(edge==='wall') w.map.block.fill(1,22*40);
    w.selfName='a';
    w.setObjects(ids.map(id=>({id,name:id,kind:1,x:20,y,dir:1,gfx:0})));
    for(const a of w.actors.values()) a.root.visible=true;
    w.setParty(ids);
    for(const dt of [16,32,65,Infinity]){
      w.spreadParty(dt);
      for(const a of w.actors.values()){
        assert.deepEqual([a.gx,a.gy],[20,y]);
        assert.ok(Math.round(a.root.x/64+a.root.y/48)<=y+1);
      }
    }
    assert.ok([...w.actors.values()].some(a=>a.root.x!==w.self.root.x || a.root.y!==w.self.root.y));
  }
});

test('地面道具与石币可见、位于人物下方、不挡路、不进小地图 NPC，可点选拾取与移除', async () => {
  const { OBJ_GOLD, OBJ_ITEM } = await import('../src/net/session.ts');
  const w = scene(501, 20);
  w.selfName = '主角';
  w.map.block = Array(400).fill(0);
  const picked = [];
  w.onPickPet = (dir) => picked.push(dir);
  w.setObjects([
    { kind: 1, id: 'me', x: 5, y: 5, dir: 0, gfx: 100000, level: 10, name: '主角' },
    { kind: OBJ_ITEM, id: 'it1', x: 6, y: 5, dir: 0, gfx: 24041, level: 0, nameColor: 0, name: '兽肉' },
    { kind: OBJ_GOLD, id: 'g1', x: 5, y: 5, dir: 0, gfx: 0, level: 0, nameColor: 4, name: '500 石币' },
  ]);
  const itemActor = w.actors.get('it1');
  const goldActor = w.actors.get('g1');
  assert.ok(itemActor && itemActor.root.visible);
  assert.ok(goldActor && goldActor.root.visible);
  assert.ok(goldActor.root.zIndex < w.self.root.zIndex);
  assert.equal(w.npcAt(6, 5), false);
  assert.deepEqual(w.pathsFrom(5, 5)(7, 5), [2, 2]);
  assert.deepEqual(w.miniInfo().actors, []);
  assert.equal(w.talkTo(itemActor), true);
  assert.equal(w.talkTo(goldActor), true);
  assert.deepEqual(picked, [2, -1]);
  w.removeObjects(['it1', 'g1']);
  assert.equal(w.actors.has('it1'), false);
  assert.equal(w.actors.has('g1'), false);
});

test('移动复用地图物件，换图和切画质隔离请求，重叠物件仍按地图扫描顺序入层', async t => {
  const job = Promise.withResolvers();
  t.mock.method(Assets, 'load', () => job.promise);
  const w = scene(601, 120);
  w.map.gfx[101] = { bmp: 602, w: 160, h: 210, ox: -80, oy: -190 };
  for (let x = 20; x < 100; x++) w.map.objs[x * 120 + x] = 101;
  w.ground.tint = 0xabcdef;
  w.redrawMapIfNeeded(60, 60);
  const first = w.parts.find(p => p.gx === 60).s;
  const loads = w.drawLoads;
  assert.ok(first.loading);
  for (const x of [68, 60]) {
    w.redrawMapIfNeeded(x, 60);
    assert.equal(w.parts.find(p => p.gx === 60).s, first);
    assert.deepEqual(w.things.children, w.parts.map(p => p.s));
    assert.equal(first.tint, w.ground.tint);
  }
  const hd = w.hd;
  w.selfPos = {x:60, y:60};
  w.setHd(!hd);
  assert.ok(first.destroyed);
  const next = w.parts.find(p => p.gx === 60).s;
  assert.notEqual(next, first);
  job.resolve(Texture.WHITE);
  await Promise.all([...loads, ...w.drawLoads]);
  assert.equal(next.texture, Texture.WHITE);
  w.drawnAt = null;
  w.redrawMapIfNeeded(60, 60);
  assert.ok(next.destroyed);
  w.setHd(hd);
});

test('百人移动逐帧核对遮挡，镜头移回、人物隐藏和离场不会保留旧深度', t => {
  const w = scene(603, 120);
  t.mock.method(w, 'requestImage', () => {});
  for (let i = 0; i < 4; i++) w.map.gfx[110+i] = {bmp: 610+i, w:240, h:280, ox:-120, oy:-240, ax:i+1, ay:5-i, pt:i, hit:i%2};
  for (let y = 40; y <= 80; y += 2)
    for (let x = 40; x <= 80; x += 2) w.map.objs[y*120+x] = 110 + ((x+y)/2)%4;
  w.redrawMapIfNeeded(60, 60);
  const people = Array.from({length:100}, (_,i) => ({visible:true, x:3840+(i%10-5)*94, y:(Math.floor(i/10)-5)*71, zIndex: i*4}));
  people.forEach((root, i) => w.actors.set(i, {root}));
  const check = () => {
    w.sortParts();
    for (const p of w.parts.filter(p => p.s.visible)) {
      let front = -Infinity;
      for (const a of people) {
        if (!a.visible || a.destroyed || Math.abs(a.x-p.sx) >= 900 || (p.hit && p.pt===3)) continue;
        const behind = (a.x/32-a.y/24)/2 > p.gx && (a.x/32+a.y/24)/2 < p.gy;
        const extent = a.x > p.sx ? p.ax : a.x < p.sx ? p.ay : 1;
        if (behind || (p.pt !== 1 && p.sy - (extent-1)*24 > a.y)) front = Math.max(front,a.zIndex);
      }
      assert.equal(p.s.zIndex, front === -Infinity ? -1e7+p.base : front+0.01+(p.base+1e5)*1e-9);
    }
  };
  check(); check();
  for (const a of people) { a.y += 17.75; a.x -= 0.5; a.zIndex = a.y; }
  check();
  w.cullGround({x:4500, y:0}); check();
  for (const a of people) a.visible = false;
  check();
  w.cullGround({x:3840, y:0}); check();
  people[0].visible = true; check();
  people[0].destroyed = true; check();
});
