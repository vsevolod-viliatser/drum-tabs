import { parseTab, ROWS, type Bar } from './parse-tab';

const NAMES: Record<(typeof ROWS)[number], string> = { CY: 'Cymbal', HH: 'Hi-hat', TT: 'Tom', SD: 'Snare', BD: 'Kick' };
const CELL = 12;
const ROW = 20;
const BARS_PER_LINE = 4;
const WIDTH = CELL * 16;
const HEIGHT = ROW * ROWS.length;

function BarView({ bar, number }: { bar: Bar; number: number }) {
  return (
    <div>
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

export function TabView({ text }: { text: string }) {
  return (
    <div className="tab" tabIndex={0} role="region" aria-label="Drum tab">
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
}
