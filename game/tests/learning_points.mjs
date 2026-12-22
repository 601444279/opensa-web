import assert from 'node:assert/strict';
import test from 'node:test';
import { Session } from '../src/net/session.ts';

test('学习点按各自角色通知，初登、换职业、重复同步和花点不触发', () => {
  const gains = [];
  const team = ['owner', 'member'].map(name => {
    const s = new Session({ onLearningPoints: n => gains.push([name, n]) });
    s.selfName = name;
    return s;
  });
  function sync(ownerClass, ownerPoints, memberPoints) {
    const row = (name, job, points) => ['1', 1, name, 0, 0, 0, 0, 80, 0, name, '', '', '', '', '', '', '', job, 3, points].join('|');
    for (const s of team) s.onObjects(row('owner', ownerClass, ownerPoints) + ',' + row('member', 2, memberPoints));
  }
  sync(0, 0, 2);
  sync(1, 1, 2);
  sync(1, 1, 1);
  assert.deepEqual(gains, []);
  sync(1, 2, 1);
  sync(1, 2, 1);
  sync(1, 1, 3);
  sync(0, 0, 3);
  sync(3, 1, 3);
  assert.deepEqual(gains, [['owner', 1], ['member', 2]]);
});
