import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const { Session } = await import('../src/net/session.ts');
const { noEnemy } = await import('../src/ui/no_enemy.ts');

test('不遇敌只认系统确认，重登补发，原地遇敌取消后忽略迟到的开启确认', () => {
  const sent = [];
  const session = new Session({ onNoEnemy: noEnemy.confirm });
  noEnemy.attach({ talk: t => sent.push(t) });
  noEnemy.set(true);
  assert.equal(noEnemy.on, false);
  session.onTalk(12, 'P|@NE 1|0', 0);
  assert.equal(noEnemy.on, false);
  session.onTalk(-1, 'P|@NE 1|0', 0);
  assert.equal(noEnemy.on, true);
  noEnemy.apply();
  assert.equal(noEnemy.on, false);
  noEnemy.set(false);
  session.onTalk(-1, 'P|@NE 1|0', 0);
  assert.equal(noEnemy.on, false);
  session.onTalk(-1, 'P|@NE 0|0', 0);
  noEnemy.apply();
  assert.deepEqual(sent, ['@noenemy 1', '@noenemy 1', '@noenemy 0']);
});
