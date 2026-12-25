import { describe, expect, it } from 'vitest';
import { barStarts } from './bars.js';

const beats = Array.from({ length: 121 }, (_, i) => i * 0.5);
const every = (n: number, from: number, to: number) => beats.filter((_, i) => i >= from && i < to && (i - from) % n === 0);
const lengths = (downbeats: number[]) => {
  const starts = barStarts(beats, downbeats);
  return starts.slice(1).map((s, i) => s - starts[i]);
};

describe('barStarts', () => {
  it('draws a waltz in bars of three', () => {
    expect(new Set(lengths(every(3, 0, 121)))).toEqual(new Set([3]));
  });

  it('cuts one bar short when the "1" moves for good', () => {
    const got = lengths([...every(4, 0, 60), ...every(4, 62, 121)]);
    expect(got.filter((l) => l !== 4)).toEqual([2]);
    expect(barStarts(beats, [...every(4, 0, 60), ...every(4, 62, 121)])).toContain(62);
  });

  it('ignores a few wrong downbeats in a row', () => {
    expect(new Set(lengths([...every(4, 0, 40), ...every(4, 42, 60), ...every(4, 60, 121)]))).toEqual(new Set([4]));
  });

  it('starts on the first beat when no downbeat was heard', () => {
    expect(barStarts(beats.slice(0, 7), [])).toEqual([0, 4]);
  });
});
