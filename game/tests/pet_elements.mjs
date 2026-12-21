import test from 'node:test';
import assert from 'node:assert/strict';
import { petElements, fixWindIcons } from '../src/ui/pet_elements.ts';

test('地水火风的纯属性和双属性大小图标', () => {
  const keys = ['earth','water','fire','wind'];
  const big = [25120,25123,25126,25129], small = [25122,25125,25128,25131];
  for (let i=0;i<4;i++) {
    assert.deepEqual(petElements({[keys[i]]:100}),[big[i]]);
    for(let j=0;j<4;j++) if(i!==j) {
      assert.deepEqual(petElements({[keys[i]]:70,[keys[j]]:30}), [big[i],small[j]].sort());
    }
  }
  assert.deepEqual(petElements({earth:50,wind:50}),[25122,25131]);
  assert.deepEqual(petElements({}),[]);
});

test('旧高清包修复风图，保留尺寸、原版和已修正的图', () => {
  const hd = Object.fromEntries(Array.from({length:16},(_,i)=>[25120+i,{file:(25120+i)+'.png',w:i}]));
  fixWindIcons(hd);
  fixWindIcons(hd);
  for (let i=0;i<16;i++) assert.deepEqual(hd[25120+i], {file:([9,11].includes(i)?25135:25120+i)+'.png',w:i});
  const original={25129:{w:16},25131:{w:12},25135:{w:40}};
  fixWindIcons(original);
  assert.equal(original[25129].file,undefined);
});
