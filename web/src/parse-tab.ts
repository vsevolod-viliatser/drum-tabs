export const ROWS = ['CY', 'HH', 'TT', 'SD', 'BD'] as const;

/** One bar: for each row (in ROWS order) its 16 cells, '-' = rest. */
export type Bar = string[];

/** Parses the text tab from the api (see buildTab in api/src/tab/tab.ts) into lines of bars. */
export function parseTab(text: string): Bar[][] {
  const lines: Bar[][] = [];
  for (const block of text.split(/^Bar \d+$/m).slice(1)) {
    const rows = ROWS.map((name) => block.match(new RegExp(`^${name}\\|(.*)\\|$`, 'm'))?.[1].split('|') ?? []);
    lines.push(rows[0].map((_, bar) => rows.map((cells) => cells[bar] ?? '')));
  }
  return lines;
}
