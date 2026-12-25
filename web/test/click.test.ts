import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clickAt } from '../src/click.ts';

const clicks = (count: number, beats: number, division: number) =>
  Array.from({ length: count }, (_, step) => clickAt(step, { beats, division }).click);

test('the first beat of each bar stands out', () => {
  assert.deepEqual(clicks(4, 3, 1), ['bar', 'beat', 'beat', 'bar']);
});

test('clicks between beats are their own kind', () => {
  assert.deepEqual(clicks(7, 2, 3), ['bar', 'between', 'between', 'beat', 'between', 'between', 'bar']);
  assert.equal(clickAt(4, { beats: 2, division: 3 }).beat, 1);
});
