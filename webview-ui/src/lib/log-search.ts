/** A part of a line of a log. */
export interface LogMatch { line: number; start: number; end: number }

/** No one steps through more, and a letter can be found a million times. */
export const MAX_MATCHES = 10_000;

/** Where a text is in a log, whatever its case. */
export function findInLog(lines: readonly string[], query: string): LogMatch[] {
  if (query === '') return [];
  const pattern = new RegExp(query.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'gi');
  const matches: LogMatch[] = [];
  for (let line = 0; line < lines.length; line++) {
    for (const match of lines[line].matchAll(pattern)) {
      if (matches.length === MAX_MATCHES) return matches;
      matches.push({ line, start: match.index, end: match.index + match[0].length });
    }
  }
  return matches;
}
