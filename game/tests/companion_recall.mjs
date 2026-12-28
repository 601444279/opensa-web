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
