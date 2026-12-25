import { memo, useEffect, useRef, type RefObject } from 'react';
import { parseTab, ROWS, type Bar } from './parse-tab';
import type { YouTubePlayer } from './Player';
import { tabPosition } from './playhead';

const NAMES: Record<(typeof ROWS)[number], string> = { CY: 'Cymbal', HH: 'Hi-hat', TT: 'Tom', SD: 'Snare', BD: 'Kick' };
const CELL = 12;
const ROW = 20;
const BARS_PER_LINE = 4;
const WIDTH = CELL * 16;
const HEIGHT = ROW * ROWS.length;

function BarView({ bar, number }: { bar: Bar; number: number }) {
  return (
    <div className="bar">
      <span className="bar-number">{number}</span>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Bar ${number}`}>
        {[0, 1, 2, 3].map((beat) => (
          <line key={beat} className={beat ? 'beat' : 'barline'} x1={beat * CELL * 4} x2={beat * CELL * 4} y1={0} y2={HEIGHT} />
        ))}
        {bar.map((cells, row) => {
          const y = (row + 0.5) * ROW;
          return (
            <g key={ROWS[row]} className={`hits ${ROWS[row]}`}>
              <line className="string" x1={0} x2={WIDTH} y1={y} y2={y} />
              {[...cells].map((c, i) => {
                const x = (i + 0.5) * CELL;
                if (c === 'x') return <path key={i} d={`M${x - 4} ${y - 4}l8 8m0-8l-8 8`} />;
                if (c === 'o') return <circle key={i} cx={x} cy={y} r={4.5} />;
                return null;
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Moves the playhead with the video. Writes to the DOM directly: a React render per frame would redraw every bar. */
function usePlayhead(beats: number[], playerRef: RefObject<YouTubePlayer | null>) {
  const tab = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bars = tab.current!.querySelectorAll<HTMLElement>('.bar');
    const line = playhead.current!;
    let current: HTMLElement | undefined;
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick);
      const position = playerRef.current && tabPosition(beats, playerRef.current.getCurrentTime());
      const bar = position ? bars[position.bar] : undefined;
      line.hidden = !bar;
      if (!position || !bar) return;

      // +0.5: hits are drawn in the middle of their cell
      const x = bar.offsetLeft + ((position.cell + 0.5) / 16) * bar.offsetWidth;
      line.style.transform = `translate(${x}px, ${bar.offsetTop}px)`;
      line.style.height = `${bar.offsetHeight}px`;

      if (bar === current) return;
      // follow the music only while the reader does: if they scrolled away, leave them there
      const last = (current ?? bar).getBoundingClientRect();
      if (last.bottom > 0 && last.top < innerHeight) bar.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      current = bar;
    });
    return () => cancelAnimationFrame(frame);
  }, [beats, playerRef]);

  return { tab, playhead };
}

type Props = { text: string; beats: number[]; playerRef: RefObject<YouTubePlayer | null> };

export const TabView = memo(function TabView({ text, beats, playerRef }: Props) {
  const { tab, playhead } = usePlayhead(beats, playerRef);
  return (
    <div className="tab" ref={tab} tabIndex={0} role="region" aria-label="Drum tab">
      <div className="playhead" ref={playhead} hidden />
      {parseTab(text).map((bars, line) => (
        <div className="tab-line" key={line}>
          <div className="row-names">
            {ROWS.map((r) => (
              <span key={r}>{NAMES[r]}</span>
            ))}
          </div>
          {bars.map((bar, i) => (
            <BarView key={i} bar={bar} number={line * BARS_PER_LINE + i + 1} />
          ))}
        </div>
      ))}
    </div>
  );
});
