import type { WorkflowJob } from './workflow-file';

// Which of a run's jobs a `name:` stands for. The file is anybody's, so its
// text never becomes a regular expression.

/** One text, one of several, or any (null). */
type Part = readonly string[] | null;

const EXPRESSION = /\$\{\{(.*?)\}\}/gs;
const MATRIX_VALUE = /^\s*matrix\.([\w-]+)\s*$/;

/** A name as far as its first expression. */
export const withoutExpressions = (name: string): string => name.split('${{')[0].replace(/[\s:([/|,-]+$/, '');

function partsOf(name: string, matrix: WorkflowJob['matrix']): Part[] {
  const parts: Part[] = [];
  let from = 0;
  for (const match of name.matchAll(EXPRESSION)) {
    parts.push([name.slice(from, match.index)]);
    const key = MATRIX_VALUE.exec(match[1])?.[1];
    const values = key !== undefined && matrix && Object.hasOwn(matrix, key) ? matrix[key] : null;
    // A skipped job keeps the expression itself.
    parts.push(values && [...values, match[0]]);
    from = match.index + match[0].length;
  }
  parts.push([name.slice(from)]);
  return parts;
}

/** Whether the parts make up the whole text. Follows all the places a part can
 *  end at once, so no text takes long. */
function fits(parts: readonly Part[], text: string): boolean {
  let ends = new Set([0]);
  for (const part of parts) {
    const next = new Set<number>();
    if (part === null) {
      for (let at = Math.min(...ends); at <= text.length; at++) next.add(at);
    } else {
      for (const at of ends) for (const option of part) if (text.startsWith(option, at)) next.add(at + option.length);
    }
    if (next.size === 0) return false;
    ends = next;
  }
  return ends.has(text.length);
}

/** The parts with the first or last expression left out, and the space beside it. */
function trims(parts: readonly Part[]): Part[][] {
  const [first, , second] = parts;
  const last = parts.at(-1), before = parts.at(-3);
  const found: Part[][] = [];
  if (last?.[0] === '' && before?.[0].endsWith(' ')) found.push([...parts.slice(0, -3), [before[0].trimEnd()]]);
  if (first?.[0] === '' && second?.[0].startsWith(' ')) found.push([[second[0].trimStart()], ...parts.slice(3)]);
  return found;
}

export interface NamePattern {
  matches(text: string): boolean;
  /** How much of it is written out. */
  fixed: number;
  /** Stands for one name only. */
  literal: boolean;
}

/** `calls`: the job calls a workflow, whose jobs have its name before theirs. */
export function namePattern(name: string, matrix?: WorkflowJob['matrix'], calls = false): NamePattern {
  const parts = partsOf(name, matrix);
  const computed = parts.length > 1;
  // GitHub leaves out the spaces at the ends, which an expression that gives
  // nothing makes: `iOS ${{ ... }}` is `iOS`.
  const trimmed = computed ? trims(parts) : [];
  // GitHub puts the values of a matrix after a name without any.
  const own = matrix && !computed ? [parts, [...parts, [' ('], null, [')']]] : [parts, ...trimmed];
  const all = calls ? own.flatMap(one => [one, [...one, [' / '], null]]) : own;
  return {
    matches: text => all.some(one => fits(one, text)),
    fixed: name.replace(EXPRESSION, '').length,
    literal: !computed && !matrix && !calls,
  };
}
