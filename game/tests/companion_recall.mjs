import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location = {port:'5280'};
globalThis.window = {};
const { CompanionManager } = await import('../src/companion/manager.ts');

test('异地召回须确认实际落点，队长走开后不发送入队申请',async()=>{
  let x=5, turns=0;
  const mgr=Object.assign(Object.create(CompanionManager.prototype),{
    def:{idx:1}, compPos:{floor:2,x:1,y:1}, online:true,
    comp:{turn:()=>{turns++;}}, host:{
      ownerFloor:()=>1,ownerPos:()=>({x,y:5}),walkable:(a,b)=>a===6&&b===5,
    }, requestCompanion:async()=>false,
  });
  assert.equal(await mgr.placeAdjacentAndFaceOwner(),false);
  assert.equal(turns,0);
  mgr.requestCompanion=async()=>{setTimeout(()=>{mgr.compPos={floor:1,x:6,y:5};},80);return true;};
  assert.equal(await mgr.placeAdjacentAndFaceOwner(),true);
  setTimeout(()=>{x=12;},50);
  assert.equal(await mgr.placeAdjacentAndFaceOwner(),false);
  assert.equal(await mgr.placeAdjacentAndFaceOwner(1),false);
  assert.equal(turns,2);
});

test('五兄弟挑战通道不反复传送，过传送点后恢复入队', async()=>{
  let y=64, moves=0, joined=false;
  const mgr=Object.assign(Object.create(CompanionManager.prototype),{
    online:true,comp:{party:()=>{joined=true;}},
    host:{ownerSession:{status:{flags:65535}},ownerFloor:()=>31706,ownerPos:()=>({x:15,y})},
    isInOwnerParty:()=>joined,placeAdjacentAndFaceOwner:async()=>{moves++;return true;},
  });
  assert.equal(await mgr.joinOwnerPartyNow(),false);
  assert.equal(moves,0);
  y=15;
  assert.equal(await mgr.joinOwnerPartyNow(),true);
  assert.equal(moves,1);
});

test('多伙伴召回串行登录，同一伙伴不重复建立连接', async()=>{
  let active=0, calls=0;
  const make=()=>Object.assign(Object.create(CompanionManager.prototype),{
    async doLogin(){calls++; assert.equal(++active,1); await new Promise(r=>setTimeout(r,5)); active--;return true;}
  });
  const a=make(), b=make();
  assert.deepEqual(await Promise.all([a.ensureOnline(),b.ensureOnline(),a.ensureOnline()]),[true,true,true]);
  assert.equal(calls,2);
});
