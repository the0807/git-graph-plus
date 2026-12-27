import type { JobLogText, LogMark } from './types';

export const MAX_LOG_BYTES = 2 * 1024 * 1024;
/** A longer line (a minified file) is cut, as drawing it would hang the view. */
const MAX_LINE_LENGTH = 5_000;

/* eslint-disable no-control-regex */
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;
/** GitHub's `2026-01-01T00:00:00.1234567Z `, GitLab's the same and `01O `. */
const TIMESTAMP = /^\uFEFF?\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z (?:\d\d[OE][+ ])?/;
const GITLAB_SECTION = /section_(?:start|end):\d+:[^\r\n]*?(?=\r|$)/g;
const GITHUB_MARK = /^##\[(group|endgroup|error|warning|notice|command|debug|section)\]/;
const STEP_START = /^\uFEFF?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z (?:(##\[group\]Run )|(Post job cleanup\.)|Cleaning up orphan processes)/;
const ERROR = /^\s*(?:fatal|panic): |\bAssertionError\b|^\s*npm (?:ERR!|error)\s|(?:^|[\s:])error(?:\[\w+\]| \w*\d)?: /i;

/** The text a terminal would show for a line: what a `\r` starts over is
 *  written over what was there. */
function visible(line: string): string {
  return line.split('\r').filter(part => part.trim() !== '').at(-1) ?? '';
}

/** Turn a raw job log (GitHub's or GitLab's) into plain lines. */
export function cleanJobLog(raw: string): JobLogText {
  let text = raw;
  let truncated = false;
  const bytes = Buffer.from(raw, 'utf8');
  // The request already keeps no more than the limit: a log that fills it was cut.
  if (bytes.length >= MAX_LOG_BYTES) {
    truncated = true;
    text = bytes.subarray(bytes.length - MAX_LOG_BYTES).toString('utf8');
    text = text.slice(text.indexOf('\n') + 1);
  }
  const lines: string[] = [];
  const errors: number[] = [];
  const markedErrors: number[] = [];
  const marks: LogMark[] = [];
  const rawLines = text.replace(/\r?\n$/, '').split('\n');
  for (const rawLine of rawLines) {
    const plain = rawLine.replace(TIMESTAMP, '').replace(ESCAPES, '');
    const content = plain.replace(GITLAB_SECTION, '');
    let line = visible(content);
    if (content !== plain && line === '') continue;
    const mark = GITHUB_MARK.exec(line);
    if (mark?.[1] === 'endgroup') continue;
    if (mark) line = line.slice(mark[0].length);
    // Before the search for errors, which a long line would hold up too.
    if (line.length > MAX_LINE_LENGTH) line = `${line.slice(0, MAX_LINE_LENGTH)}…`;
    const marked = mark?.[1] === 'error';
    if (marked) markedErrors.push(lines.length);
    if (marked || ERROR.test(line)) errors.push(lines.length);
    const start = STEP_START.exec(rawLine);
    if (start) marks.push({ line: lines.length, at: `${start[1]}Z`, kind: start[2] ? 'run' : start[3] ? 'post' : 'end' });
    lines.push(line);
  }
  return { lines, truncated, errors, markedErrors, marks };
}
