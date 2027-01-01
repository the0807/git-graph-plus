import { BOLD, DIM } from '../../../src/pipelines/log-colors';
import type { LogColor } from '../../../src/pipelines/types';
import type { LogMatch } from './log-search';

/** A run of letters that look the same. */
export interface LogPart { text: string; classes: string }

/** `c1` to `c16` are the terminal's colors. */
const classesOf = (style: number) => [style % BOLD > 0 && `c${style % BOLD}`, (style & BOLD) > 0 && 'bold', (style & DIM) > 0 && 'dim'].filter(Boolean).join(' ');

/** A piece of a line, cut where a color or what was searched for starts or ends. */
export function logParts(text: string, start: number, end: number, colors: readonly LogColor[], matches: readonly LogMatch[], current: LogMatch | null): LogPart[] {
  const cuts = new Set([start, end]);
  const cut = (at: number) => { if (at > start && at < end) cuts.add(at); };
  for (const [, from, to] of colors) { cut(from); cut(to); }
  for (const match of matches) { cut(match.start); cut(match.end); }
  const places = [...cuts].sort((a, b) => a - b);
  return places.slice(1).map((to, i) => {
    const from = places[i];
    const color = colors.find(([, a, b]) => a <= from && b >= to);
    const match = matches.find(({ start, end }) => start <= from && end >= to);
    return { text: text.slice(from, to), classes: [color && classesOf(color[3]), match && (match === current ? 'match current-match' : 'match')].filter(Boolean).join(' ') };
  });
}

/** What belongs to each line, for a list in the order of the lines. */
export function byLine<T>(all: readonly T[], lineOf: (one: T) => number): Map<number, T[]> {
  const lines = new Map<number, T[]>();
  for (const one of all) {
    const line = lineOf(one);
    const own = lines.get(line);
    if (own) own.push(one);
    else lines.set(line, [one]);
  }
  return lines;
}
