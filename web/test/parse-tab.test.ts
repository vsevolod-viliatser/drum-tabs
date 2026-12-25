import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTab } from '../src/parse-tab.ts';

const REST = '-'.repeat(16);

test('splits lines into bars, rows in CY HH TT SD BD order', () => {
  const kick = 'o-------o-------';
  const snare = '----o-------o---';
  const text = [
    'Song | with pipes',
    'Tempo: ~120 BPM',
    '',
    'Bar 1',
    ...['CY', 'HH', 'TT'].map((r) => `${r}|${REST}|${REST}|`),
    `SD|${snare}|${REST}|`,
    `BD|${kick}|${REST}|`,
    '',
    'Bar 3',
    ...['CY', 'HH', 'TT', 'SD'].map((r) => `${r}|${REST}|`),
    `BD|${kick}|`,
    '',
  ].join('\n');

  assert.deepEqual(parseTab(text), [
    [
      [REST, REST, REST, snare, kick],
      [REST, REST, REST, REST, REST],
    ],
    [[REST, REST, REST, REST, kick]],
  ]);
});

test('a tab with no bars is empty', () => {
  assert.deepEqual(parseTab('Song\nTempo: ~0 BPM\n'), []);
});
