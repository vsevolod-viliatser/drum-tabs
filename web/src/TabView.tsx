import { memo, useEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { parseTab, ROWS, type Beat } from './parse-tab';
import type { YouTubePlayer } from './Player';
import { tabPosition } from './playhead';


/** A run of rests stays one text node, each hit gets its own element. */
const splitHits = (cells: string) => cells.match(/-+|[^-]/g) ?? [];

/** Beats are 4 characters wide, or 8 when split finer; triplets spread their 3 or 6 cells over the same width. */
function beatStyle(cells: number): CSSProperties {
  const width = cells > 4 ? 8 : 4;
  return { width: `${width}ch`, letterSpacing: `${width / cells - 1}ch` };
}

function BarView({ beats, number }: { beats: Beat[]; number: number }) {
  return (
    <div className="bar">
      <div className="bar-number">{number}</div>
      <div className="beats">
        {beats.map(({ count, rows }, b) => (
          <div key={b} className="beat" data-cells={count.length} style={beatStyle(count.length)}>
            {rows.map((cells, row) => (
              <div key={ROWS[row]} className={ROWS[row]}>
                {splitHits(cells).map((part, i) => (part[0] === '-' ? part : <b key={i} className={part}>{part}</b>))}
              </div>
            ))}
            <div className="count" aria-hidden>
              <i>{count[0]}</i>
              {count.slice(1)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TabLine({ bars, firstNumber }: { bars: Beat[][]; firstNumber: number }) {
  return (
    <div className="tab-line">
      <div className="row-names">
        {ROWS.map((r) => (
          <div key={r}>{r}</div>
        ))}
      </div>
      {bars.map((bar, i) => (
        <BarView key={i} beats={bar} number={firstNumber + i} />
      ))}
    </div>
  );
}

/** Moves the playhead with the video. Writes to the DOM directly: a React render per frame would redraw every bar. */
function usePlayhead(beats: number[], playerRef: RefObject<YouTubePlayer | null>) {
  const tab = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const beatElements = tab.current!.querySelectorAll<HTMLElement>('.beat');
    const line = playhead.current!;
    let current: HTMLElement | undefined;
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick);
      const position = playerRef.current && tabPosition(beats, playerRef.current.getCurrentTime());
      const beat = position ? beatElements[position.beat] : undefined;
      line.hidden = !beat;
      if (!position || !beat) return;
      const bar = beat.closest<HTMLElement>('.bar')!;

      // +0.5: hits are drawn in the middle of their cell
      const x = beat.offsetLeft + (position.within + 0.5 / Number(beat.dataset.cells)) * beat.offsetWidth;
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
      {parseTab(text).map(({ firstBar, bars }) => (
        <TabLine key={firstBar} bars={bars} firstNumber={firstBar} />
      ))}
    </div>
  );
});
