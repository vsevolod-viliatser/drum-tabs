import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tabPosition } from '../src/playhead.ts';

// the second bar is played twice as slow
const beats = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7];

test('maps time to a beat, following tempo changes', () => {
  assert.deepEqual(tabPosition(beats, 1), { beat: 0, within: 0 });
  assert.deepEqual(tabPosition(beats, 1.75), { beat: 1, within: 0.5 });
  assert.deepEqual(tabPosition(beats, 3), { beat: 4, within: 0 });
  assert.deepEqual(tabPosition(beats, 4.5), { beat: 5, within: 0.5 });
});

test('no position before the first beat or after the last', () => {
  assert.equal(tabPosition(beats, 0.5), null);
  assert.equal(tabPosition(beats, 7), null);
  assert.equal(tabPosition([], 1), null);
});
