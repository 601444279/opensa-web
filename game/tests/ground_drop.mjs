import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeStr, toGbk } from '../src/net/saproto.ts';
import { isGroundObj, OBJ_GOLD, OBJ_ITEM, parseWorldObjects } from '../src/net/session.ts';

test('C 包解析地面道具与石币，不再丢弃 OBJTYPE_ITEM / OBJTYPE_GOLD', () => {
  const raw = [
    `1|1|a1|10|12|3|100000|50|0|${escapeStr(toGbk('主角'))}|`,
    `2|b2|11|12|24041|4|${escapeStr(toGbk('扬奇洛斯的手爪'))}`,
    '3|c3|10|13|2500',
  ].join(',');
  const objs = parseWorldObjects(raw);
  assert.equal(objs.length, 3);
  assert.equal(isGroundObj(objs[0].kind), false);
  assert.equal(isGroundObj(objs[1].kind), true);
  assert.equal(isGroundObj(objs[2].kind), true);
  assert.deepEqual(objs[1], {
    kind: OBJ_ITEM,
    id: 'b2',
    x: 11,
    y: 12,
    dir: 0,
    gfx: 24041,
    level: 0,
    nameColor: 4,
    name: '扬奇洛斯的手爪',
  });
  assert.deepEqual(objs[2], {
    kind: OBJ_GOLD,
    id: 'c3',
    x: 10,
    y: 13,
    dir: 0,
    gfx: 0,
    level: 0,
    nameColor: 4,
    name: '2500 石币',
  });
});
