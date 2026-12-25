export const ROWS = ['CY', 'HH', 'TT', 'SD', 'FT', 'BD'] as const;

/** One beat: its count ("1e&a", "1tl", ...) and, for each row in ROWS order, one character per cell, '-' = rest. */
export type Beat = { count: string; rows: string[] };
export type Line = { firstBar: number; bars: Beat[][] };

/** Parses the text tab from the api (see buildTab in api/src/tab/tab.ts). */
export function parseTab(text: string): Line[] {
  // split with a capture group: [title, bar number, rows, bar number, rows, ...]
  const parts = text.split(/^Bar (\d+)$/m);
  const lines: Line[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const row = (label: string) => parts[i + 1].match(new RegExp(`^${label}\\|(.*)\\|$`, 'm'))?.[1].split('|');
    const rows = ROWS.map((name) => row(name) ?? []);
    const counts = row('  ') ?? rows[0].map(() => '1e&a2e&a3e&a4e&a'); // tabs made before pipeline version 5
    lines.push({
      firstBar: Number(parts[i]),
      bars: counts.map((count, bar) =>
        [...count.matchAll(/\d\D+/g)].map((beat) => ({
          count: beat[0],
          rows: rows.map((cells) => cells[bar]?.slice(beat.index, beat.index + beat[0].length) ?? '-'.repeat(beat[0].length)),
        })),
      ),
    });
  }
  return lines;
}
