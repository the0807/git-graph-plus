import type { Commit } from './types';

/** From the badge the branch leaves to the last dot, however many there are. */
export const DOT_TURNS_MS = 220;
/** With so few that they would wait for each other: about as long as one takes. */
const LONGEST_STEP_MS = 110;

/** A row on the page, from the top of the graph down. */
interface DotRow {
  hash: string;
  /** Whether its dot (a commit not pushed or not pulled) goes. */
  dotGoes: boolean;
  inView: boolean;
}

/** The current branch, by the badge it has in the graph. */
export function headBranch(commits: readonly Commit[]): string | undefined {
  for (const { refs } of commits) {
    const head = refs.find(ref => ref.type === 'head');
    if (head) return head.name;
  }
  return undefined;
}

/**
 * When each row changes as a push or a pull takes the dots away, in ms: one after
 * another from the lowest up, as the branch goes. Those in view share the time.
 * What is below them, as the badge the branch leaves, goes before the first dot,
 * and what is above, as the one it gets, comes with the last. Empty when no dot in view goes.
 */
export function dotTurns(rows: readonly DotRow[]): Map<string, number> {
  const goes = ({ dotGoes, inView }: DotRow) => dotGoes && inView;
  const top = rows.findIndex(goes);
  if (top < 0) return new Map();
  const bottom = rows.findLastIndex(goes);
  const steps = bottom - top + 1;
  const step = Math.min(LONGEST_STEP_MS, DOT_TURNS_MS / steps);
  return new Map(rows.map(({ hash }, i) => [hash, Math.round(step * Math.min(steps, Math.max(0, bottom + 1 - i)))]));
}
