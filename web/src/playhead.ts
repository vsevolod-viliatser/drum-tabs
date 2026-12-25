/**
 * Where time t falls on the tab: bar index and fractional 1/16 cell within it.
 * `beats` starts on the "1" of bar 1. Uses the tracked beats, not the BPM, so tempo drift stays aligned.
 */
export function tabPosition(beats: number[], t: number): { bar: number; cell: number } | null {
  const i = beats.findLastIndex((b) => b <= t);
  if (i < 0 || i === beats.length - 1) return null;
  const position = i + (t - beats[i]) / (beats[i + 1] - beats[i]);
  return { bar: Math.floor(position / 4), cell: (position % 4) * 4 };
}
