/** How many rows of a diff are drawn or left out together. A multiple of 8, so
 *  that the hatching of the side-by-side view, which repeats every 8px, goes on
 *  from one block to the next. */
export const BLOCK_ROWS = 48;

/** Rows drawn at once, before it is known which are in view: about a screen. */
const FIRST_ROWS = 100;

/** Some rows of a hunk, `end` not included. */
export interface DiffBlock {
  start: number;
  end: number;
  /** Among the first rows of the diff. */
  first: boolean;
}

/** The blocks of each hunk, from how many rows the hunks have. */
export function diffBlocks(hunkRows: readonly number[]): DiffBlock[][] {
  let above = 0;
  return hunkRows.map(rows => {
    const blocks: DiffBlock[] = [];
    for (let start = 0; start === 0 || start < rows; start += BLOCK_ROWS) {
      const end = Math.min(start + BLOCK_ROWS, rows);
      blocks.push({ start, end, first: above < FIRST_ROWS });
      above += end - start;
    }
    return blocks;
  });
}

/** How many of the lines that look longest are measured: how wide a character
 *  is drawn depends on the font, so the longest is only known by its width. */
const WIDEST_LINES = 3;

// CJK, Hangul, full-width forms and emoji take about two columns.
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\ud83c-\ud83e][\udc00-\udfff]/;
const PLAIN = /^[\x20-\x7e]*$/;

function columns(text: string, tabSize: number): number {
  if (PLAIN.test(text)) return text.length;
  let n = 0;
  for (const char of text) {
    if (char === '\t') n += tabSize - (n % tabSize);
    else n += WIDE.test(char) ? 2 : 1;
  }
  return n;
}

/** The lines that decide how wide the diff is, which has to be known without
 *  drawing all of them. */
export function widestLines<T extends { content: string }>(lines: Iterable<T>, tabSize: number): T[] {
  const widest: Array<{ line: T; width: number }> = [];
  for (const line of lines) {
    const width = columns(line.content, tabSize);
    if (widest.length === WIDEST_LINES && width <= widest[WIDEST_LINES - 1].width) continue;
    widest.push({ line, width });
    widest.sort((a, b) => b.width - a.width);
    widest.length = Math.min(widest.length, WIDEST_LINES);
  }
  return widest.map(({ line }) => line);
}
