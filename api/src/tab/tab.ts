export const INSTRUMENTS = ['CY', 'HH', 'TT', 'SD', 'BD'] as const;
export type Instrument = (typeof INSTRUMENTS)[number];

export type Transcription = {
  onsets: Record<Instrument, number[]>;
  /** The HH onsets played open. Missing in results from pipeline version 1. */
  openHats?: number[];
  beats: number[];
  downbeats: number[];
};

const SYMBOL: Record<Instrument, string> = { CY: 'x', HH: 'x', TT: 'o', SD: 'o', BD: 'o' };
const OPEN_HAT = 'o'; // the usual tab convention: x closed, o open
const BEATS_PER_BAR = 4; // spec: 4/4 only
const CELLS_PER_BEAT = 4; // 1/16 grid
const CELLS_PER_BAR = BEATS_PER_BAR * CELLS_PER_BEAT;
const BARS_PER_LINE = 4;
const DOWNBEAT_MATCH_S = 0.07;

/**
 * Bars are built from beats, not from downbeats: the downbeat tracker only picks
 * the phase (which beat of every 4 is "1"), by majority vote. One spurious or
 * missed downbeat then can't produce a 2- or 6-beat bar.
 */
function downbeatPhase(beats: number[], downbeats: number[]): number {
  const votes = [0, 0, 0, 0];
  for (const d of downbeats) {
    const i = beats.findIndex((b) => Math.abs(b - d) < DOWNBEAT_MATCH_S);
    if (i >= 0) votes[i % BEATS_PER_BAR]++;
  }
  return votes.indexOf(Math.max(...votes));
}

/** Beat times starting at the "1" of bar 1, so clients can map playback time onto the tab. */
export const beatsFromBarOne = (t: Transcription) => t.beats.slice(downbeatPhase(t.beats, t.downbeats));

/** Position of time t in beats (fractional), relative to the tracked beats, so tempo drift stays aligned. */
function beatPosition(beats: number[], t: number): number {
  let i = 0;
  while (i < beats.length - 2 && beats[i + 1] <= t) i++;
  return i + (t - beats[i]) / (beats[i + 1] - beats[i]);
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function buildTab(t: Transcription, title: string): { text: string; bpm: number } {
  const { beats } = t;
  const bpm = beats.length > 1 ? Math.round(60 / median(beats.slice(1).map((b, i) => b - beats[i]))) : 0;
  const phase = downbeatPhase(beats, t.downbeats);
  const barCount = Math.max(0, Math.floor((beats.length - 1 - phase) / BEATS_PER_BAR));

  const openHats = new Set(t.openHats);
  const openCells = new Set<number>();
  const grid = new Map<Instrument, Set<number>>(INSTRUMENTS.map((name) => [name, new Set()]));
  if (beats.length > 1) {
    for (const name of INSTRUMENTS) {
      for (const time of t.onsets[name] ?? []) {
        // rounding to the nearest 1/16 rolls an early hit onto the next beat, across bar lines too
        const cell = Math.round((beatPosition(beats, time) - phase) * CELLS_PER_BEAT);
        if (cell < 0 || cell >= barCount * CELLS_PER_BAR) continue;
        grid.get(name)!.add(cell);
        if (name === 'HH' && openHats.has(time)) openCells.add(cell);
      }
    }
  }

  const lines = [title, `Tempo: ~${bpm} BPM`, ''];
  for (let first = 0; first < barCount; first += BARS_PER_LINE) {
    const bars = Array.from({ length: Math.min(BARS_PER_LINE, barCount - first) }, (_, k) => first + k);
    lines.push(`Bar ${first + 1}`);
    for (const name of INSTRUMENTS) {
      const cells = bars.map((bar) =>
        Array.from({ length: CELLS_PER_BAR }, (_, c) => {
          const cell = bar * CELLS_PER_BAR + c;
          if (!grid.get(name)!.has(cell)) return '-';
          return name === 'HH' && openCells.has(cell) ? OPEN_HAT : SYMBOL[name];
        }).join(''),
      );
      lines.push(`${name}|${cells.join('|')}|`);
    }
    lines.push('');
  }
  return { text: lines.join('\n'), bpm };
}
