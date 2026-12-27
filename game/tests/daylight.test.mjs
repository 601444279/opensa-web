import assert from 'node:assert/strict';
import test from 'node:test';
import { daylight, syncGameTime, gameHour } from '../src/world/daylight.ts';
import { Session } from '../src/net/session.ts';
import { MSG } from '../src/net/saproto.ts';

test('昼夜与服务端时钟同步，跨日、黄昏、深夜和晨光连续', t => {
  let now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  syncGameTime(1620);
  assert.equal(gameHour(), 307);
  assert.ok(daylight(gameHour()).glow > 0);
  now += 3780000;
  assert.equal(gameHour(), 0);
  assert.deepEqual(daylight(0), {tint: 0xffffff, glow: 0});
  assert.equal(daylight(246).tint, 0xffc898);
  assert.equal(daylight(480).glow, 1);
  assert.equal(daylight(760).glow, 0);
  for (let i = 0; i < 1024; i++) {
    const a = daylight(i), b = daylight((i+1)%1024);
    for (const shift of [0,8,16]) assert.ok(Math.abs(((a.tint >> shift)&255) - ((b.tint >> shift)&255)) <= 5);
  }
});

test('地图包按原版调色板开关昼夜，保留事件层', () => {
  let result;
  const s = new Session({ onMapEvents: v => result = v });
  s.int = (_, i) => [1000,0,0,2,1][i];
  for (const [suffix, fixed] of [['',false],['\\z',false],['\\z-1',false],['\\z0',true],['\\z14',true]]) {
    s.str = () => 'map'+suffix+'|||3,8';
    s.dispatch({func: MSG.M_R});
    assert.equal(result.fixedPalette, fixed);
    assert.deepEqual(result.events, [3,8]);
  }
});

test('本机时间回拨跨过游戏日零点，校准后按服务器夜间显示', t => {
  let now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  syncGameTime(0);
  now -= 3780000;
  assert.equal(gameHour(), 307);
  syncGameTime(0);
  assert.equal(gameHour(), 0);
});
