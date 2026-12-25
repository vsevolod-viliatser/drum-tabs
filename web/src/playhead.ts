/**
 * Where time t falls on the tab: beat index and how far into that beat, 0..1.
 * `beats` starts on the "1" of bar 1. Uses the tracked beats, not the BPM, so tempo drift stays aligned.
 */
export function tabPosition(beats: number[], t: number): { beat: number; within: number } | null {
  const beat = beats.findLastIndex((b) => b <= t);
  if (beat < 0 || beat === beats.length - 1) return null;
  return { beat, within: (t - beats[beat]) / (beats[beat + 1] - beats[beat]) };
}
