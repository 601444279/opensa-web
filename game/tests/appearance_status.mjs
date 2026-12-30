import assert from 'node:assert/strict';
import test from 'node:test';
import {StatusStore} from '../src/net/status.ts';

test('永久换造型保留眼口，其他状态消息不修改头像',()=>{
  const s=new StatusStore(v=>v);
  s.face=30017;
  let mask='', n=2**29;
  while(n){mask='0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'[n%62]+mask;n=Math.floor(n/62);}
  s.apply('P'+mask+'|100030');
  assert.equal(s.face,30167);
  s.apply('P2|123');
  s.apply('P'+mask+'|101234');
  assert.equal(s.face,30167);
});
test('会心说明统一为装备数值，保留盾牌格挡率',()=>{
  const s=new StatusStore(v=>v);
  for (const label of ['会心一击率上升 +10','会心一击+10','会心一击率+10%']) {
    assert.equal(s.parseItem(9,['盾','','0',label+' 格挡率+10%']).memo,'会心值 +10 格挡率+10%');
  }
});
