import { barStarts } from './bars.js';
import { divideBeats, placeHit, type Division } from './grid.js';

export const INSTRUMENTS = ['CY', 'HH', 'TT', 'SD', 'FT', 'BD'] as const;
export type Instrument = (typeof INSTRUMENTS)[number];

export type Transcription = {
  /** FT (floor tom) is missing when all toms are in TT. */
  onsets: Record<Exclude<Instrument, 'FT'>, number[]> & { FT?: number[] };
  /** The HH onsets played open. Missing in results from pipeline version 1. */
  openHats?: number[];
  /** The onsets that are two strokes close together. Missing before pipeline version 3. */
  flams?: Partial<Record<Instrument, number[]>>;
  beats: number[];
  downbeats: number[];
};

const SYMBOL: Record<Instrument, string> = { CY: 'x', HH: 'x', TT: 'o', SD: 'o', FT: 'o', BD: 'o' };
// the usual tab convention: hi-hat x closed, o open; f flam
const OPEN_HAT = 'o';
const FLAM = 'f';
const LINE_WIDTH = 64; // characters: four bars of sixteenths
/** The count under each beat, one character per cell. It also tells a reader how the beat is divided. */
const COUNT: Record<Division, string> = { 4: '#e&a', 3: '#tl', 6: '# t l ', 8: '# e & a ' };

/** Beat times starting at the "1" of bar 1, so clients can map playback time onto the tab. */
export const beatsFromBarOne = (t: Transcription) => t.beats.slice(barStarts(t.beats, t.downbeats)[0]);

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
  const beatMs = beats.length > 1 ? 1000 * median(beats.slice(1).map((b, i) => b - beats[i])) : 0;
  const bpm = beatMs ? Math.round(60_000 / beatMs) : 0;
  const starts = barStarts(beats, t.downbeats);
  const barCount = Math.max(0, starts.length - 1); // the last start only closes the bar before it

  const raw = INSTRUMENTS.map((name) => (beats.length > 1 ? (t.onsets[name] ?? []) : []).map((time) => beatPosition(beats, time)));
  // the hit model answers a constant 10-20 ms early compared to the beat model
  const late = raw.flat().map((p) => p * 4 - Math.round(p * 4));
  const shift = late.length ? median(late) / 4 : 0;
  const rows = raw.map((row) => row.map((p) => p - shift));
  const divisions = divideBeats(rows, beatMs);
  const triplets = [...divisions.values()].filter((d) => d % 3 === 0).length;
  const silent: Division = triplets > divisions.size / 2 ? 3 : 4; // beats without hits are counted like the rest of the song
  const divisionOf = (beat: number) => divisions.get(beat) ?? silent;

  const openHats = new Set(t.openHats);
  // `beat:cell` -> symbol, for each row
  const grid = INSTRUMENTS.map((name, r) => {
    const flams = new Set(t.flams?.[name]);
    const row = new Map<string, string>();
    rows[r].forEach((position, i) => {
      const time = t.onsets[name]![i];
      const { beat, cell } = placeHit(position, divisions, beatMs);
      const key = `${beat}:${cell}`;
      const special = flams.has(time) ? FLAM : name === 'HH' && openHats.has(time) ? OPEN_HAT : undefined;
      // two hits in one cell: the more specific symbol wins
      if (special || !row.has(key)) row.set(key, special ?? SYMBOL[name]);
    });
    return row;
  });

  const beatsOf = (bar: number) => Array.from({ length: starts[bar + 1] - starts[bar] }, (_, i) => starts[bar] + i);
  // one fine beat makes the whole bar wide, so that equal time takes equal space within a bar
  const isWide = (bar: number) => beatsOf(bar).some((beat) => divisionOf(beat) > 4);
  const widthOf = (bar: number) => beatsOf(bar).length * (isWide(bar) ? 8 : 4);
  const lines = [title, `Tempo: ~${bpm} BPM`, ''];
  for (let bar = 0; bar < barCount; ) {
    const bars = [bar];
    let width = widthOf(bar++);
    while (bar < barCount && width + widthOf(bar) <= LINE_WIDTH) {
      width += widthOf(bar);
      bars.push(bar++);
    }
    // a plain beat in a wide bar is stretched: drawn on twice as many cells, the added ones empty
    const line = (label: string, draw: (beat: number, stretched: boolean, place: number) => string) =>
      lines.push(`${label}|${bars.map((b) => beatsOf(b).map((beat, i) => draw(beat, isWide(b) && divisionOf(beat) <= 4, i)).join('')).join('|')}|`);
    lines.push(`Bar ${bars[0] + 1}`);
    INSTRUMENTS.forEach((name, r) => {
      if (!t.onsets[name]) return;
      line(name, (beat, stretched) => Array.from({ length: divisionOf(beat) }, (_, c) => (grid[r].get(`${beat}:${c}`) ?? '-') + (stretched ? '-' : '')).join(''));
    });
    line('  ', (beat, stretched, i) => COUNT[(divisionOf(beat) * (stretched ? 2 : 1)) as Division].replace('#', String(i + 1)));
    lines.push('');
  }
  return { text: lines.join('\n'), bpm };
}
