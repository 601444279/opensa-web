import test from 'node:test';
import assert from 'node:assert/strict';
import { lookFromFace, pickTeamLook } from '../src/companion/types.ts';

// char_base.c ridePetTable, in character creation order.
const mounts = [352,396,351,353,396,353,354,354,352,351,353,396];
const tigers = ['2031','1203','1302','2031','1032','2130','0312','0231','3201','1320','2103','3021'];
test('all 48 protagonist looks can complete five mount groups, four tigers and four colors', () => {
  for (let who = 0; who < 12; who++) for (let color = 0; color < 4; color++) {
    const party = [lookFromFace(30000 + who * 100 + color * 25)];
    while (party.length < 5) party.push(pickTeamLook(party));
    assert.equal(new Set(party.map(l => mounts[l.who])).size, 5);
    assert.equal(new Set(party.map(l => tigers[l.who][l.color])).size, 4);
    assert.equal(new Set(party.map(l => l.color)).size, 4);
  }
});
test('legacy duplicate riders keep their looks and add a missing group', () => {
  const party = Array(4).fill(Object.freeze(lookFromFace(30000)));
  assert.notEqual(mounts[pickTeamLook(Object.freeze(party)).who], 352);
});
