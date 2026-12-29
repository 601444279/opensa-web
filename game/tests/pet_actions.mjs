import test from 'node:test';
import assert from 'node:assert/strict';
import { petActions, setPetAction } from '../src/ui/pet_actions.ts';

function choose(target, changes = {}) {
  const calls = [];
  const error = setPetAction({
    player: { ridePetNo: -1 }, pets: [{ hp: 30 }], battlePet: -1, petState: [0,0,0,0,0],
    ...changes,
  }, 0, target, {
    onRide: slot => calls.push(['ride', slot]),
    onSelectPet: slot => calls.push(['battle', slot]),
    onPetState: (slot, state) => calls.push([slot, state]),
  });
  return [error, calls];
}

test('详情直接切状态，先收回原状态，不轮转到中间状态', () => {
  assert.deepEqual(choose('ride', { battlePet: 0 }), [undefined,[['battle',-1],[0,0],['ride',0]]]);
  assert.deepEqual(choose('battle', { player:{ ridePetNo:0 } }), [undefined,[['ride',-1],[0,0],['battle',0]]]);
  assert.deepEqual(choose('standby'), [undefined,[[0,1]]]);
  assert.deepEqual(choose('rest', {petState:[1,1,1,1,0]}), [undefined,[[0,0]]]);
  assert.deepEqual(Object.keys(petActions).sort(), ['battle','rest','ride','standby']);
  assert.deepEqual(choose('rest', {petState:[4]}), [undefined,[[0,0]]]);
});
test('详情不抢其他宠物的状态，失效时不发送任何操作', () => {
  for (const [target, state] of [
    ['ride',{player:{ridePetNo:2}}], ['battle',{battlePet:1}], ['battle',{pets:[{hp:0}]}],
    ['standby',{petState:[0,1,1,1,1]}], ['rest',{pets:[]}],
  ]) {
    const [error, calls] = choose(target,state);
    assert.ok(error);
    assert.deepEqual(calls,[]);
  }
});
