import { useEffect, useRef, useState } from 'react';
import { startClicks } from './click';

const MIN_BPM = 30;
const MAX_BPM = 260;
const DIVISIONS = [
  { value: 1, label: 'Quarters' },
  { value: 2, label: 'Eighths' },
  { value: 3, label: 'Triplets' },
  { value: 4, label: 'Sixteenths' },
];

/** `songBpm` is the tempo of the open song, if there is one. */
export function Metronome({ songBpm }: { songBpm: number | null }) {
  const [bpm, setBpm] = useState(songBpm || 100);
  const [beats, setBeats] = useState(4);
  const [division, setDivision] = useState(1);
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<number | null>(null);

  const liveBpm = useRef(bpm);
  const changeBpm = (value: number) => {
    const next = Math.min(MAX_BPM, Math.max(MIN_BPM, value));
    liveBpm.current = next;
    setBpm(next);
  };

  useEffect(() => {
    if (!running) return;
    const stop = startClicks({ beats, division }, () => liveBpm.current, setCurrent);
    return () => {
      stop();
      setCurrent(null);
    };
  }, [running, beats, division]);

  return (
    <main className="metronome">
      <h1>Metronome</h1>
      <ol className="pulse" style={{ gridTemplateColumns: `repeat(${beats}, 1fr)` }} aria-hidden>
        {Array.from({ length: beats }, (_, i) => (
          <li key={i} className={i === current ? 'now' : undefined}>
            {i + 1}
          </li>
        ))}
      </ol>
      <div className="tempo">
        <output htmlFor="bpm">
          <b>{bpm}</b> BPM
        </output>
        <button onClick={() => changeBpm(bpm - 1)} aria-label="Slower by 1 BPM">
          −
        </button>
        <input id="bpm" type="range" min={MIN_BPM} max={MAX_BPM} value={bpm} onChange={(e) => changeBpm(Number(e.target.value))} aria-label="Tempo in BPM" />
        <button onClick={() => changeBpm(bpm + 1)} aria-label="Faster by 1 BPM">
          +
        </button>
      </div>
      <div className="settings">
        <label>
          Beats in a bar
          <select value={beats} onChange={(e) => setBeats(Number(e.target.value))}>
            {[2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Clicks
          <select value={division} onChange={(e) => setDivision(Number(e.target.value))}>
            {DIVISIONS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {!!songBpm && songBpm !== bpm && (
          <button className="quiet" onClick={() => changeBpm(songBpm)}>
            Song tempo, {songBpm}
          </button>
        )}
      </div>
      <button className="go" onClick={() => setRunning(!running)}>
        {running ? 'Stop' : 'Start'}
      </button>
    </main>
  );
}
