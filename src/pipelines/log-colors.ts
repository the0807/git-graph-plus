import type { LogColor } from './types';

// The colors of a job's log, which come as a terminal is told them.

/** A style's bits above the color, which is one more than its number. */
export const BOLD = 32;
export const DIM = 64;
const COLOR = 31;

/* eslint-disable no-control-regex */
const ESCAPES = /\x1b(?:\[([0-?]*)[ -/]*([@-~])|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

/** What `\x1b[...m` makes of a style. */
function restyled(style: number, params: string): number {
  // Nearly always one of these, a few on each line of a long log.
  const only = params.length < 3 ? Number(params) : NaN;
  if (only === 0) return 0;
  if (only >= 30 && only <= 37) return (style & ~COLOR) | (only - 29);
  if (only === 39) return style & ~COLOR;
  const codes = params.split(';').map(Number);
  let next = style;
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) next = 0;
    else if (code === 1) next |= BOLD;
    else if (code === 2) next |= DIM;
    else if (code === 22) next &= ~(BOLD | DIM);
    else if (code >= 30 && code <= 37) next = (next & ~COLOR) | (code - 29);
    else if (code >= 90 && code <= 97) next = (next & ~COLOR) | (code - 81);
    else if (code === 38 || code === 39) next &= ~COLOR;
    // One of 256, or of all, has its numbers behind it.
    if (code === 38 || code === 48) i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0;
  }
  return next;
}

/** Reads lines one after another: a style goes on until it is changed. */
export class AnsiReader {
  private style = 0;

  /** The text without what is for a terminal, and what of it has a style. */
  read(line: string): { text: string; colors: [start: number, end: number, style: number][] } {
    const colors: [number, number, number][] = [];
    let text = '';
    const add = (part: string) => {
      const start = text.length;
      text += part;
      if (this.style === 0 || part === '') return;
      const last = colors.at(-1);
      if (last && last[1] === start && last[2] === this.style) last[1] = text.length;
      else colors.push([start, text.length, this.style]);
    };
    let from = 0;
    if (line.includes('\x1b')) {
      ESCAPES.lastIndex = 0;
      for (let match = ESCAPES.exec(line); match; match = ESCAPES.exec(line)) {
        add(line.slice(from, match.index));
        from = match.index + match[0].length;
        if (match[2] === 'm') this.style = restyled(this.style, match[1]);
      }
    }
    add(line.slice(from));
    return { text, colors };
  }
}

/** The colors of the part of a line that is shown, from `from` on. */
export function colorsWithin(colors: readonly [number, number, number][], line: number, from: number, length: number): LogColor[] {
  return colors.flatMap(([start, end, style]): LogColor[] => {
    const first = Math.max(0, start - from);
    const last = Math.min(length, end - from);
    return last > first ? [[line, first, last, style]] : [];
  });
}
