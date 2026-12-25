import { memo, useEffect, useRef, type RefObject } from 'react';
import { parseTab, ROWS, type Bar } from './parse-tab';
import type { YouTubePlayer } from './Player';
import { tabPosition } from './playhead';

const NAMES: Record<(typeof ROWS)[number], string> = { CY: 'cymbals', HH: 'hi-hat', TT: 'toms', SD: 'snare', BD: 'kick' };
const BARS_PER_LINE = 4;
const COUNT = '1e&a2e&a3e&a4e&a';

/** A run of rests stays one text node, each hit gets its own element. */
const splitHits = (cells: string) => cells.match(/-+|[^-]/g) ?? [];

function BarView({ bar, number }: { bar: Bar; number: number }) {
  return (
    <div className="bar">
      <div className="bar-number">{number}</div>
      <div className="bar-rows">
        {bar.map((cells, row) => (
          <div key={ROWS[row]} className={ROWS[row]}>
            {splitHits(cells).map((part, i) => (part[0] === '-' ? part : <b key={i} className={part}>{part}</b>))}
          </div>
        ))}
      </div>
      <div className="count" aria-hidden>
        {COUNT}
      </div>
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
              <div key={r}>{r}</div>
            ))}
          </div>
          {bars.map((bar, i) => (
            <BarView key={i} bar={bar} number={line * BARS_PER_LINE + i + 1} />
          ))}
        </div>
      ))}
      <p className="legend">
        {ROWS.map((r) => `${r} ${NAMES[r]}`).join(' · ')}
        <br />
        HH: x closed, o open
      </p>
    </div>
  );
});
