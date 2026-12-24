import test from 'node:test';
import assert from 'node:assert/strict';
import { petShopRows } from '../src/ui/pet_sale.ts';

const pet = { name: '摩吉摩吉', level: 1, maxHp: 82 };
const leader = { face: 30000, player: { gold: 500 }, party: [null, null, { name: '同伴', id: 204 }, { name: '路人', id: 208 }],
  pets: Array(5).fill(pet), petState: [], battlePet: 1 };
const member = { displayName: '小石头', state: { charName: '同伴', inParty: true, floor: 1003 },
  session: { status: { face: 30100, player: { ridePetNo: 0, gold: 999 }, pets: [pet, null, pet, pet, pet], petState: [0, 0, 0, 1, 4] } } };

test('主角满格仍有伙伴空位，保留真实队号和宠物格，不混入真人队友或队友余额', () => {
  const rows = petShopRows(leader, [member], 1003);
  assert.deepEqual(rows.map(r => [r.idx, r.name, r.pets.length]), [[0, '主角', 5], [2, '小石头', 5]]);
  assert.deepEqual(rows.map(r => r.obj), [0, 204]);
  assert.deepEqual(rows.map(r => r.face), [30000, 30100]);
  assert.equal(rows[0].pets[1].unavailable, '出战中');
  assert.equal(rows[1].pets[1], null);
  assert.deepEqual(rows[1].pets.map(p => p?.unavailable), ['骑乘中', undefined, undefined, '待命中', '邮件中']);
  assert.equal(rows[1].pets[2].pet, pet);
  assert.equal(leader.player.gold, 500);
  assert.ok(rows.every(r => !('gold' in r)));
});

test('离队、掉线、跨图、战斗、忙碌伙伴都不能操作', () => {
  for (const change of [{ inParty: false }, { floor: 2000 }, { inBattle: true }, { busy: true }]) {
    const m = { ...member, state: { ...member.state, ...change } };
    assert.equal(petShopRows(leader, [m], 1003).length, 1);
  }
  assert.equal(petShopRows(leader, [{ ...member, session: null }], 1003).length, 1);
});
