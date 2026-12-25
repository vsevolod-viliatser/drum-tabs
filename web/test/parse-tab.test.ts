import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTab } from '../src/parse-tab.ts';

const tab = (count: string[]) =>
  [
    'Song | with pipes',
    'Tempo: ~120 BPM',
    '',
    'Bar 7',
    'CY|----------------|',
    'HH|x-x-x-x-x-x-x-x-|',
    'TT|----------------|',
    'SD|----o-------o---|',
    'BD|o-------o-------|',
    ...count,
    '',
  ].join('\n');

test('splits a bar into beats by its count line, whatever each beat is divided into', () => {
  const [line] = parseTab(tab(['  |1e&a2tl3 e & a |']));
  assert.equal(line.firstBar, 7);
  assert.deepEqual(
    line.bars[0].map((b) => b.count),
    ['1e&a', '2tl', '3 e & a '],
  );
  assert.deepEqual(line.bars[0][1].rows, ['---', 'x-x', '---', 'o--', '---', '---']);
});

test('older tabs without a count line are sixteenths', () => {
  const [bar] = parseTab(tab([]))[0].bars;
  assert.deepEqual(
    bar.map((b) => b.count),
    ['1e&a', '2e&a', '3e&a', '4e&a'],
  );
  assert.deepEqual(bar[3].rows, ['----', 'x-x-', '----', 'o---', '----', '----']);
});

test('a tab with no bars is empty', () => {
  assert.deepEqual(parseTab('Song\nTempo: ~0 BPM\n'), []);
});
