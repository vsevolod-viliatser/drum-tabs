import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tabPosition } from '../src/playhead.ts';

// the second bar is played twice as slow
const beats = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7];

test('maps time to bar and cell, following tempo changes', () => {
  assert.deepEqual(tabPosition(beats, 1), { bar: 0, cell: 0 });
  assert.deepEqual(tabPosition(beats, 1.75), { bar: 0, cell: 6 });
  assert.deepEqual(tabPosition(beats, 3), { bar: 1, cell: 0 });
  assert.deepEqual(tabPosition(beats, 4.5), { bar: 1, cell: 6 });
});

test('no position before the first beat or after the last', () => {
  assert.equal(tabPosition(beats, 0.5), null);
  assert.equal(tabPosition(beats, 7), null);
  assert.equal(tabPosition([], 1), null);
});
