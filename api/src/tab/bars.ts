const DOWNBEAT_MATCH_S = 0.07;
const THREE_SHARE = 0.75; // of downbeats that agree on bars of three
const SHORT_BAR_COST = 8; // downbeats that must agree before a bar is cut short

/** Which beats the tracker heard as a "1". */
function heardOnes(beats: number[], downbeats: number[]): Set<number> {
  return new Set(downbeats.map((d) => beats.findIndex((b) => Math.abs(b - d) < DOWNBEAT_MATCH_S)).filter((i) => i >= 0));
}

/** 3 for 3/4 and 6/8 songs, else 4: in 5/4 and 7/4 the tracker's downbeats are too erratic to tell. */
function beatsPerBar(ones: Set<number>): 3 | 4 {
  const agreeOn = (length: number) => Math.max(...Array.from({ length }, (_, p) => [...ones].filter((i) => i % length === p).length));
  return agreeOn(3) > THREE_SHARE * ones.size && agreeOn(3) > agreeOn(4) ? 3 : 4;
}

/**
 * Index of the first beat of every bar, plus the beat that closes the last one.
 * All bars are equally long unless many downbeats in a row say the "1" has moved (a 2/4 bar in a 4/4 song):
 * then one bar is cut short and the rest of the song follows the new "1". One stray downbeat changes nothing.
 */
export function barStarts(beats: number[], downbeats: number[]): number[] {
  const ones = heardOnes(beats, downbeats);
  const length = beatsPerBar(ones);
  // Viterbi: score[p] is the best count of matched downbeats with the current beat at place p of its bar
  let score: number[] = Array.from({ length }, (_, p) => (p > 0 ? 0 : ones.has(0) ? 1.5 : 0.5)); // on a tie the first beat is a "1"
  const cameFrom: number[][] = [];
  for (let i = 1; i < beats.length; i++) {
    const from = score.map((_, p) => (p + length - 1) % length);
    const next = from.map((p) => score[p]);
    score.forEach((s, p) => {
      if (s - SHORT_BAR_COST > next[0]) [next[0], from[0]] = [s - SHORT_BAR_COST, p];
    });
    if (ones.has(i)) next[0]++;
    cameFrom.push(from);
    score = next;
  }

  const starts: number[] = [];
  let place = score.indexOf(Math.max(...score));
  for (let i = beats.length - 1; i >= 0; i--) {
    if (place === 0) starts.unshift(i);
    if (i > 0) place = cameFrom[i - 1][place];
  }
  return starts;
}
