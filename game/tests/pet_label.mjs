import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../src/data/encounter.json' with { type: 'json' };
import { legacyPetName, petLabel } from '../src/ui/pet_label.ts';
import { petCards } from '../src/ui/pet_sale.ts';
import { shrineWindow } from '../src/net/session.ts';

test('全图鉴显示名唯一，原版物种无需另起称呼', () => {
  const labels = new Set();
  for (const pet of catalog.pets) {
    const label = petLabel(pet);
    assert.ok(!labels.has(label), label);
    labels.add(label);
  }
});

test('原版图鉴 245 和 306 分别对应火魔兽和无属性魔兽，兼容旧奖品名和收藏', () => {
  const pets = [335, 1060].map(no => ({ ...catalog.pets.find(p => p.no === no), freeName: '阿宝' }));
  assert.deepEqual(pets.map(p => [p.name,p.gfx,p.attr,p.base]), [
    ['翟貝',101437,[0,0,100,0],[24,44,24,26]],
    ['雷帝斯洛',101501,[0,0,0,0],[26,42,24,29]],
  ]);
  assert.equal(legacyPetName('翟貝',101437), '雷帝斯洛');
  assert.equal(legacyPetName('翟贝里恩',101437), '雷帝斯洛');
  assert.deepEqual(petCards({ pets, player: {}, petState: [] }).map(c => c.name), ['翟貝·阿宝', '雷帝斯洛·阿宝']);
  assert.equal(shrineWindow('@gfx-101437:【稀有】宠物 路 雷帝斯洛 路 代收 小白\n@gfx-101501:宠物 · 雷帝斯洛').text,
    '【稀有】宠物 · 翟貝 · 代收 小白\n宠物 · 雷帝斯洛');
});

test('普通人龙保留原名，改造人龙沿用图鉴中的改字，兼容旧档', () => {
  for (const [i,name] of ['利则诺顿','扬奇洛斯','邦奇诺','布鲁顿','邦浦洛斯'].entries()) {
    const p = catalog.pets.find(p => p.no === 2061+i);
    assert.equal(p.name, name+'改');
    assert.equal(petLabel({...p,name}), p.name);
    assert.equal(legacyPetName(p.name,p.gfx), name);
    assert.equal(petLabel(catalog.pets.find(q => q.name === name)), name);
  }
});

test('强化黑蛙和蛙王与同造型的普通里昂蛙分开', () => {
  assert.deepEqual(['黑蛙','黑蛙王','里昂蛙'].map(name => petLabel({name, gfx:100886})),
    ['强化版·黑蛙','强化版·黑蛙王','里昂蛙']);
  assert.equal(petLabel({name:'翟贝里恩',gfx:101437}), '翟貝');
});
