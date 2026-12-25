/** How many cells a beat is split into: 4 = sixteenths, 3 and 6 = triplets, 8 = 1/32. */
export type Division = 3 | 4 | 6 | 8;
export type Cell = { beat: number; cell: number };

// Cost of choosing a division before looking at the hits: the plainer reading wins unless the timing disagrees.
const STRAIGHT: Record<Division, number> = { 4: 0, 3: 4, 8: 5, 6: 6 };
const TRIPLET_FEEL: Record<Division, number> = { 3: 0, 6: 2, 4: 10, 8: 14 };
const DIVISIONS: Division[] = [4, 3, 8, 6];

const EARLY_MS = 30; // a hit this much before a beat belongs to it
const SAME_MOMENT_MS = 25; // different drums hit together
const POSITION_SPREAD_MS = 18;
const GAP_SPREAD_MS = 12; // players drift against the beat but keep the strokes of a fill even
const MERGED_HIT_COST = 8;

/** Squared error in units of the expected spread, capped so one stray hit can't decide the beat. */
const misfit = (ms: number, spread: number) => Math.min(10, (ms / spread) ** 2 / 2);

const beatOf = (position: number, beatMs: number) => Math.floor(position + EARLY_MS / beatMs);

/** Cost of drawing one beat with the given division. `rows` are hit positions inside the beat, 0..1, per instrument. */
function costOf(rows: number[][], division: Division, beatMs: number): number {
  let cost = 0;
  for (const row of rows) cost += MERGED_HIT_COST * (row.length - new Set(row.map((p) => Math.round(p * division))).size);

  const moments: number[] = [];
  for (const p of rows.flat().sort((a, b) => a - b)) {
    if (!moments.length || (p - moments[moments.length - 1]) * beatMs > SAME_MOMENT_MS) moments.push(p);
  }
  moments.forEach((p, i) => {
    const onGrid = Math.round(p * division) / division;
    cost += misfit((p - onGrid) * beatMs, POSITION_SPREAD_MS);
    if (i === 0) return;
    const previous = moments[i - 1];
    const gridGap = onGrid - Math.round(previous * division) / division;
    cost += misfit((p - previous - gridGap) * beatMs, GAP_SPREAD_MS);
  });
  return cost;
}

/** Picks a division for every beat that has hits. `rows` are hit positions in beats, one array per instrument. */
export function divideBeats(rows: number[][], beatMs: number): Map<number, Division> {
  const byBeat = new Map<number, number[][]>();
  rows.forEach((row, r) => {
    for (const position of row) {
      const beat = beatOf(position, beatMs);
      if (!byBeat.has(beat)) byBeat.set(beat, rows.map(() => []));
      byBeat.get(beat)![r].push(position - beat);
    }
  });
  const pick = (prior: Record<Division, number>) => {
    const best = new Map<number, Division>();
    for (const [beat, hits] of byBeat) {
      const costs = DIVISIONS.map((d) => prior[d] + costOf(hits, d, beatMs));
      best.set(beat, DIVISIONS[costs.indexOf(Math.min(...costs))]);
    }
    return best;
  };
  const straight = pick(STRAIGHT);
  const triplets = [...straight.values()].filter((d) => d === 3 || d === 6).length;
  // a shuffle or 12/8 song: beats that could be read either way are triplets too
  return triplets > straight.size / 2 ? pick(TRIPLET_FEEL) : straight;
}

/** Nearest cell for a hit. A hit just before the next beat rolls onto it, across bar lines too. */
export function placeHit(position: number, divisions: Map<number, Division>, beatMs: number): Cell {
  const beat = beatOf(position, beatMs);
  const division = divisions.get(beat) ?? 4;
  const cell = Math.max(0, Math.round((position - beat) * division));
  return cell === division ? { beat: beat + 1, cell: 0 } : { beat, cell };
}
