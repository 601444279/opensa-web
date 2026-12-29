import assert from 'node:assert/strict';
import test from 'node:test';
import { requestLakeGuide } from '../src/ui/lake_guide.ts';
globalThis.location = {port:'5280'};
globalThis.window = {};
const { World } = await import('../src/world/world.ts');

test('点带路人需要确认，离站或取消不发组队，原有队伍先解散', async () => {
  const log = [];
  const request = (team, yes, near, party) => requestLakeGuide(team, async () => yes,
    () => near, () => party, req => log.push(req), () => {});
  const mate = {state:{joined:true}, leave:async () => { log.push('leave'); return true; }};
  await request([mate], false, true, true);
  await request([], false, true, false);
  await request([], true, false, false);
  assert.deepEqual(log, []);
  await request([mate], true, true, true);
  await request([], true, true, false);
  assert.deepEqual(log, ['leave',0,1]);
});

test('相邻点击带路人进入组队，普通 NPC 保留对话，走开后不能错加', () => {
  const self = {gx:394,gy:341,face:() => {}};
  const guide = {gx:394,gy:340,data:{name:'巴那姆湖带路人',kind:11,id:'guide'}};
  let check, normal = 0;
  const w = Object.assign(Object.create(World.prototype), {
    self, map:{floor:300}, actors:new Map([['guide',guide]]), party:[], path:[],
    onLakeGuide:(dir,adjacent) => { assert.equal(dir,0); check=adjacent; }, onLook:() => normal++,
  });
  w.talkTo(guide);
  assert.equal(check(),true);
  guide.gx++;
  assert.equal(check(),false);
  guide.data.name='村民';
  w.talkTo(guide);
  assert.equal(normal,1);
});

test('路人在传送格和 NPC 旁留空，远处或透明角不拦截，重叠时 NPC 优先', () => {
  const w = Object.assign(Object.create(World.prototype), {
    map:{w:9,h:9,block:Array(81).fill(0)}, eventAt:new Map([[40,3]]), actors:new Map(),
    party:[], self:{gx:1,gy:1}, tileAt:()=>({cx:1,cy:2}),
  });
  assert.equal(w.fakeFree(3,3),false);
  assert.equal(w.fakeFree(2,2),true);
  const crowd = {gx:2,gy:2,data:{kind:1},root:{visible:true,zIndex:99},hitBody:()=>2,hitLabel:()=>false};
  const npc = {...crowd,data:{kind:2},root:{visible:true,zIndex:1}};
  w.actors.set('crowd1',crowd);
  w.actors.set('npc',npc);
  assert.equal(w.fakeFree(2,3),false);
  assert.equal(w.actorAt(0,0),npc);
  w.actors.delete('npc');
  assert.equal(w.actorAt(0,0),crowd);
  w.self.gx=5;
  assert.equal(w.actorAt(0,0),null);
  crowd.isStall=true;
  assert.equal(w.actorAt(0,0),crowd);
  w.tileAt=()=>({cx:4,cy:4});
  assert.equal(w.actorAt(0,0),null);
  w.tileAt=()=>({cx:2,cy:2});
  crowd.hitBody=()=>1;
  crowd.distTo=()=>1;
  assert.equal(w.actorAt(0,0),null);
});
