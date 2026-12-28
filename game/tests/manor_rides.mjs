import test from 'node:test';
import assert from 'node:assert/strict';
import { Guide } from '../src/ui/guide.ts';
import { StatusStore } from '../src/net/status.ts';
import { manors } from '../src/ui/manors.ts';
import encounter from '../src/data/encounter.json' with { type: 'json' };

test('三个购证档与图鉴的宠名、价格、庄园和坐标一致', () => {
  assert.equal(new Set(manors.map(m=>m.item)).size,10);
  assert.equal(new Set(manors.map(m=>m.gfx)).size,10);
  assert.equal(manors.reduce((sum,m)=>sum+m.price,0),1900000);
  for (const m of manors) {
    const p = encounter.pets.find(p=>p.gfx===m.gfx && p.ride);
    assert.ok(p?.rideNote.includes(m.name+'骑宠证'));
    assert.ok(p.rideNote.includes(m.manor+'（'+m.x+','+m.y+'）'));
    assert.ok(p.rideNote.includes(m.trans+'转80级'));
    assert.ok(p.rideNote.includes(m.price/10000+'万石币'));
  }
});

test('旧角色补提示，重复登录不重弹，下一档和另一角色仍可提示', () => {
  const seen = new Map(), tips = [];
  globalThis.localStorage = {getItem:k=>seen.get(k),setItem:(k,v)=>seen.set(k,v)};
  const guide = Object.assign(Object.create(Guide.prototype), {show:(text,tag)=>tips.push([text,tag])});
  function login(name,tier) {
    guide.enter(name,80);
    const group=manors.filter(m=>m.trans===tier);
    guide.manor(tier,group.map(m=>m.manor).join('、'),group[0].price,()=>{});
  }
  login('阿石',2); login('阿石',2); login('阿石',1); login('阿石',3); login('小雨',1);
  assert.equal(tips.length,3);
  assert.match(tips[0][0],/伊甸庄园.*亚伊欧庄园.*20万/);
  assert.match(tips[1][0],/瑞尔亚斯庄园.*50万/);
  assert.match(tips[2][0],/萨姆吉尔庄园.*10万/);
});

test('只在授予时播放动效，背包刷新和重登只更新收藏', () => {
  const status = new StatusStore(s=>s);
  assert.equal(status.apply('MANOR|511|-1'),'MANOR');
  assert.equal(status.apply('MANOR|1023|9'),'MANOR:9');
  assert.equal(status.apply('MANOR|1023|-1'),'MANOR');
  assert.equal(status.manorMask,1023);
});
