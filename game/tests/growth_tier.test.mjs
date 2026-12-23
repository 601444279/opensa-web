import test from 'node:test';
import assert from 'node:assert/strict';
import { growthTier } from '../src/ui/petgrowth.ts';

test('图鉴成长六级按全体排名，临界同分同级', () => {
  const scores = Array.from({length: 100}, (_, i) => 10 - i / 10);
  assert.deepEqual([0, 4, 5, 14, 15, 29, 30, 49, 50, 74, 75, 99].map(i => growthTier(scores[i], scores)),
    ['SS','SS','S','S','A','A','B','B','C','C','D','D']);
  scores[5] = scores[4] - 0.001;
  assert.equal(growthTier(scores[5], scores), 'SS');
});
