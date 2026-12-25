export type Rhythm = { beats: number; division: number };
export type Click = 'bar' | 'beat' | 'between';

/** `step` counts clicks from the start: `division` of them per beat, `beats` beats per bar. */
export function clickAt(step: number, { beats, division }: Rhythm): { click: Click; beat: number } {
  const beat = Math.floor(step / division) % beats;
  return { beat, click: step % division ? 'between' : beat ? 'beat' : 'bar' };
}

const SOUND: Record<Click, { hz: number; volume: number }> = {
  bar: { hz: 1600, volume: 0.9 },
  beat: { hz: 1100, volume: 0.6 },
  between: { hz: 800, volume: 0.25 },
};
const LOOK_AHEAD_S = 0.12;

/**
 * Timers are too shaky to play on, so a timer only books clicks a little ahead on the audio clock, which is exact.
 * `bpm` is read for every click, so the tempo can change while it runs. Returns a function that stops it.
 */
export function startClicks(rhythm: Rhythm, bpm: () => number, onBeat: (beat: number) => void): () => void {
  const audio = new AudioContext();
  let step = 0;
  let next = audio.currentTime + 0.06;
  const pending = new Set<number>();

  const book = () => {
    next = Math.max(next, audio.currentTime); // after the computer slept: carry on, don't play the missed clicks at once
    while (next < audio.currentTime + LOOK_AHEAD_S) {
      const { click, beat } = clickAt(step++, rhythm);
      const { hz, volume } = SOUND[click];
      const tone = new OscillatorNode(audio, { frequency: hz });
      const level = new GainNode(audio, { gain: 0 });
      level.gain.setValueAtTime(volume, next);
      level.gain.exponentialRampToValueAtTime(0.001, next + 0.05);
      tone.connect(level).connect(audio.destination);
      tone.start(next);
      tone.stop(next + 0.05);
      if (click !== 'between') {
        const timer = window.setTimeout(() => {
          pending.delete(timer);
          onBeat(beat);
        }, (next - audio.currentTime) * 1000);
        pending.add(timer);
      }
      next += 60 / bpm() / rhythm.division;
    }
  };
  book();
  const timer = setInterval(book, 25);
  return () => {
    clearInterval(timer);
    pending.forEach(clearTimeout);
    audio.close();
  };
}
