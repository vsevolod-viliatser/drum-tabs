import { describe, expect, it } from 'vitest';
import { beatsFromBarOne, buildTab, type Transcription } from './tab.js';

const empty = { CY: [], HH: [], TT: [], SD: [], BD: [] };
// 120 BPM: a beat every 0.5 s, 17 beats = 4 full bars of 4/4 plus the closing beat
const beats = Array.from({ length: 17 }, (_, i) => i * 0.5);
const downbeats = [0, 2, 4, 6, 8];

const row = (text: string, name: string, line = 0) => text.split('\n').filter((l) => l.startsWith(`${name}|`))[line];

describe('buildTab', () => {
  it('places hits on a 16-cell grid per bar and reports tempo', () => {
    const t: Transcription = { onsets: { ...empty, BD: [0, 2], SD: [0.5, 1.5], HH: [0, 0.25] }, beats, downbeats };
    const { text, bpm } = buildTab(t, 'Song');
    expect(bpm).toBe(120);
    expect(text).toContain('Tempo: ~120 BPM');
    expect(row(text, 'BD')).toBe('BD|o---------------|o---------------|----------------|----------------|');
    expect(row(text, 'SD')).toBe('SD|----o-------o---|----------------|----------------|----------------|');
    expect(row(text, 'HH')).toBe('HH|x-x-------------|----------------|----------------|----------------|');
  });

  it('starts bars at the downbeat phase and drops a pickup before it', () => {
    const t: Transcription = { onsets: { ...empty, BD: [0, 0.5] }, beats, downbeats: [0.5, 2.5, 4.5, 6.5] };
    const { text } = buildTab(t, 'Song');
    // pickup beat at 0 dropped; 0.5 is bar 1 cell 0; only 3 full bars fit after the pickup
    expect(row(text, 'BD')).toBe('BD|o---------------|----------------|----------------|');
  });

  it('rolls a hit played slightly early onto the next beat, even across a bar line', () => {
    const t: Transcription = { onsets: { ...empty, SD: [1.99] }, beats, downbeats };
    expect(row(buildTab(t, 'Song').text, 'SD')).toBe('SD|----------------|o---------------|----------------|----------------|');
  });

  it('shows two hits in one cell as one hit', () => {
    const t: Transcription = { onsets: { ...empty, SD: [0.5, 0.51] }, beats, downbeats };
    expect(row(buildTab(t, 'Song').text, 'SD')).toBe('SD|----o-----------|----------------|----------------|----------------|');
  });

  it('keeps 4/4 bars when the downbeat tracker adds a spurious downbeat', () => {
    const t: Transcription = { onsets: { ...empty, BD: [4] }, beats, downbeats: [0, 2, 3, 4, 6, 8] };
    const bars = row(buildTab(t, 'Song').text, 'BD').split('|').slice(1, -1);
    expect(bars.map((b) => b.length)).toEqual([16, 16, 16, 16]);
    expect(bars[2]).toBe('o---------------');
  });

  it('wraps every 4 bars onto a new line block', () => {
    const long = Array.from({ length: 33 }, (_, i) => i * 0.5);
    const t: Transcription = { onsets: { ...empty, BD: [8] }, beats: long, downbeats: [0, 2, 4, 6, 8, 10, 12, 14, 16] };
    const { text } = buildTab(t, 'Song');
    expect(text).toContain('Bar 5');
    expect(row(text, 'BD', 1)).toBe('BD|o---------------|----------------|----------------|----------------|');
  });
});

describe('open hi-hats', () => {
  it('marks open hits with o and closed ones with x', () => {
    const t: Transcription = { onsets: { ...empty, HH: [0, 0.25, 0.5] }, openHats: [0.25], beats, downbeats };
    expect(row(buildTab(t, 'Song').text, 'HH')).toBe('HH|x-o-x-----------|----------------|----------------|----------------|');
  });
});

describe('fast rolls', () => {
  const roll = Array.from({ length: 8 }, (_, i) => 1 + i * 0.0625); // 1/32 at 120 BPM, on beat 3

  it('draws only the bar with the roll wide and keeps every hit', () => {
    const { text } = buildTab({ onsets: { ...empty, SD: roll, BD: [0, 1, 2] }, beats, downbeats }, 'Song');
    expect(row(text, 'SD')).toBe('SD|----------------oooooooo--------|----------------|----------------|');
    expect(row(text, 'BD')).toBe('BD|o---------------o---------------|o---------------|----------------|');
    expect(row(text, '  ')).toBe('  |1 e & a 2 e & a 3 e & a 4 e & a |1e&a2e&a3e&a4e&a|1e&a2e&a3e&a4e&a|');
  });

  it('wraps to a new line once a line is full, and numbers it by its first bar', () => {
    const { text } = buildTab({ onsets: { ...empty, SD: roll }, beats, downbeats }, 'Song');
    expect(text.match(/^Bar \d+$/gm)).toEqual(['Bar 1', 'Bar 4']);
  });
});

describe('flams', () => {
  it('marks a flam with f, also when a plain hit shares its cell', () => {
    const t: Transcription = { onsets: { ...empty, SD: [0.5, 1.5, 1.52] }, flams: { SD: [1.5] }, beats, downbeats };
    expect(row(buildTab(t, 'Song').text, 'SD')).toBe('SD|----o-------f---|----------------|----------------|----------------|');
  });
});

describe('beatsFromBarOne', () => {
  it('drops the pickup beats before the first "1"', () => {
    const t: Transcription = { onsets: empty, beats, downbeats: [0.5, 2.5, 4.5, 6.5] };
    expect(beatsFromBarOne(t)).toEqual(beats.slice(1));
  });
});

describe('triplet songs', () => {
  const beats = Array.from({ length: 9 }, (_, i) => i * 0.76);
  const at = (beat: number, ...thirds: number[]) => thirds.map((t) => (beat + t / 3) * 0.76);

  it('spaces plain triplets like the sextuplets in the same bar, and counts silent beats in triplets', () => {
    const SD = [...at(0, 0, 0.5, 1, 1.5, 2, 2.5), ...at(1, 0, 1, 2), ...at(2, 0, 1, 2)];
    const { text } = buildTab({ onsets: { ...empty, SD }, beats, downbeats: [0] }, 'Song');
    expect(text).toContain('SD|oooooo' + 'o-o-o-' + 'o-o-o-' + '------|------------|');
    expect(text).toContain('  |1 t l 2 t l 3 t l 4 t l |1tl2tl3tl4tl|');
  });
});
