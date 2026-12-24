import assert from 'node:assert/strict';
import test from 'node:test';
import { StatusStore } from '../src/net/status.ts';
import { petFoot, petGearSlot, petSlotMask, PET_SLOTS } from '../src/ui/pet_equipment.ts';

const parts = id => PET_SLOTS.filter((_, i) => petSlotMask(id) & (1 << i)).map(s => s[0]).join('');
test('宠装按客户端部位顺序亮格，未知种类不开放', () => {
  assert.equal(parts(1), '头牙胸背脚');
  assert.equal(parts(91), '头牙胸背爪脚');
  assert.equal(parts(231), '头翅牙胸背脚');
  assert.equal(parts(271), '头翅牙胸背爪脚');
  assert.equal(parts(undefined), '');
  assert.equal(parts(99999), '');
});

test('脚型与部位分开传递', () => {
  for (const [id, kind] of [[271, 1], [2, 2], [221, 3]]) {
    assert.equal(petFoot(id), kind);
    assert.equal(petGearSlot({ flags: (kind << 9) | (7 << 6) }), 6);
  }
  assert.equal(petFoot(99999), 0);
});

test('全量宠物包保留成长点和空格，换宠或卸下不残留装备', () => {
  const st = new StatusStore(s => s);
  const full = 'K0|1|' + '1|'.repeat(18) + '0|乌力||1|2|3|4|5|0|1|4|1234|';
  const gear = (slot, name) => [slot, name, '', 0, slot === 0 ? 'HP+13  DEF+4' : slot === 3 ? 'HP+32 ATK+3 DEF+9 SPD+6' : '测试', 22700, 0, 0, 1, (slot+1)<<6, '100%', 1, '', 31].join('|') + '|';
  st.apply(full + gear(0, '头') + gear(6, '脚'));
  assert.equal(st.pets[0].gearHp, 13);
  assert.equal(st.pets[0].gearDef, 4);
  assert.equal(st.pets[0].allocPoint, 1234);
  assert.equal(st.petGear[0][0].name, '头');
  assert.equal(st.petGear[0][1], undefined);
  assert.equal(petGearSlot(st.petGear[0][6]), 6);
  assert.equal(petGearSlot({flags: 63}), -1);
  st.apply(full + gear(0, '头') + gear(3, '胸'));
  assert.equal(petGearSlot(st.petGear[0][3]), 3);
  const { gearHp, gearAtk, gearDef, gearQuick } = st.pets[0];
  assert.deepEqual([gearHp, gearAtk, gearDef, gearQuick], [45, 3, 13, 6]);
  st.apply(full);
  assert.equal(st.pets[0].gearAtk, 0);
  assert.equal(st.pets[0].gearQuick, 0);
  assert.equal(st.pets[0].gearHp, 0);
  assert.equal(st.pets[0].gearDef, 0);
  assert.deepEqual(st.petGear[0], []);
  st.apply(full + gear(0, '头'));
  st.apply('K0|0');
  assert.deepEqual(st.petGear[0], []);
});
