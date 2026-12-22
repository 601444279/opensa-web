import test from 'node:test';
import assert from 'node:assert/strict';
import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';

const quarry = LATE_REGION_QUESTS.find(q => q.id === 'lj29');
const charm = '库伊的闪亮护身符', mirror = '心性之镜', key = '采石场的钥匙';
function step(items, now = [30, 54, 69], end = [4], floor = 30600) {
  return quarry.state({ has: name => items.includes(name), now: n => now.includes(n),
    end: n => end.includes(n), floor, compHas: () => '' }).step;
}

test('库伊先发蛙洞护身符，再借镜，拿镜后可以导航到六楼', () => {
  assert.match(step([key]).text, /护身符/);
  assert.match(step([key], [30, 54]).text, /心性之镜/);
  const next = step([key, charm]);
  assert.match(next.text, /再和库伊/);
  assert.equal(next.where.floor, 30600);
  assert.deepEqual(step([key, charm, mirror], [54, 69], [4, 30]).where,
    { floor: 31907, x: 30, y: 25, who: '精灵的使者出没区' });
  assert.equal(step([mirror], [54], [4, 30]).where.floor, 31902);
  assert.equal(step([mirror, '真实之眼'], [54], [4, 30], 31907).where.floor, 31909);
  assert.match(step([charm, mirror], [54, 69], [4, 29, 30]).text, /还给/);
});
