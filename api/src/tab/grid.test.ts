import { describe, expect, it } from 'vitest';
import { divideBeats, placeHit } from './grid.js';

const BEAT_MS = 760;
const divide = (...rows: number[][]) => Object.fromEntries(divideBeats(rows, BEAT_MS));

describe('divideBeats', () => {
  it('keeps sixteenths played a little off the grid', () => {
    expect(divide([0.01, 0.26, 0.49, 0.77], [0, 0.52])).toEqual({ 0: 4 });
  });

  it('finds a sextuplet fill, also when it rushes (In Bloom, bars 21 and 28)', () => {
    expect(divide([0, 0.16], [0.32, 0.48, 0.65, 0.8])).toEqual({ 0: 6 });
    expect(divide([-0.02, 0.13, 0.3, 0.46, 0.63, 0.79])).toEqual({ 0: 6 });
  });

  it('finds a 1/32 roll (In Bloom, bar 16)', () => {
    expect(divide([-0.01, 0.12, 0.25, 0.37, 0.49, 0.62, 0.74, 0.86], [0, 0.49])).toEqual({ 0: 8 });
  });

  it('finds plain triplets', () => {
    expect(divide([0, 0.34, 0.66])).toEqual({ 0: 3 });
  });

  it('counts the whole song in triplets once most beats are', () => {
    // beat 3 has only its downbeat, which fits any division
    expect(divide([0, 0.66, 1, 1.67, 2, 2.66, 3])).toEqual({ 0: 3, 1: 3, 2: 3, 3: 3 });
  });
});

describe('placeHit', () => {
  const divisions = divideBeats([[0, 0.34, 0.66]], BEAT_MS);

  it('uses the division of its own beat', () => {
    expect(placeHit(0.66, divisions, BEAT_MS)).toEqual({ beat: 0, cell: 2 });
    expect(placeHit(1.5, divisions, BEAT_MS)).toEqual({ beat: 1, cell: 2 });
  });

  it('gives an early hit to the next beat', () => {
    expect(placeHit(0.98, divisions, BEAT_MS)).toEqual({ beat: 1, cell: 0 });
    expect(placeHit(0.9, divisions, BEAT_MS)).toEqual({ beat: 1, cell: 0 });
  });
});
