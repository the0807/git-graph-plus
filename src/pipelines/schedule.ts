import type { ForgeError } from './http';

export interface ScheduleState {
  now: number;
  /** Something on screen shows the runs. */
  visible: boolean;
  /** The user is in another app. */
  away: boolean;
  /** Without a login the forge allows few requests. */
  signedIn: boolean;
  view: 'tab' | 'graph';
  /** Whose runs are going on: `mine` are those of the current branch and of
   *  what was just pushed. Not one that waits for somebody. */
  active: 'mine' | 'others' | 'none';
  /** When a push went out whose runs are looked for. */
  pushedAt: number | null;
  newRunSeen: boolean;
  /** The forge doesn't answer this login: only the user can change that. */
  refused: boolean;
  /** The forge takes no requests until then. */
  blockedUntil: number | null;
}

const AFTER_PUSH_MS = 5_000;
/** How long a push's runs are looked for: it may well start none. */
const AFTER_PUSH_LIMIT_MS = 60_000;
const RUNNING_MS = 10_000;
/** For others' runs in the graph, and for new ones that nothing here tells of:
 *  a tag pushed in a terminal, a run started on the web. An answer that didn't
 *  change doesn't count against GitHub's limit. */
const IDLE_MS = 30_000;
/** With nothing to follow, while the user is in another app. */
const AWAY_MS = 120_000;
/** Between two looks for older runs that wait for somebody. */
export const HELD_MS = 300_000;
/** GitHub allows 60 requests an hour without a login: this leaves room for the
 *  jobs of the run on screen. */
export const PUBLIC_MS = 150_000;
/** The same with nothing to follow: several windows share those requests. */
const PUBLIC_IDLE_MS = 300_000;

/** Whether a push's runs are still looked for. */
export function isSearching(now: number, pushedAt: number | null, newRunSeen: boolean): boolean {
  return pushedAt !== null && !newRunSeen && now - pushedAt < AFTER_PUSH_LIMIT_MS;
}

/** Milliseconds until the next look, or null when none is of use. */
export function nextPollDelay({ now, visible, away, signedIn, view, active, pushedAt, newRunSeen, refused, blockedUntil }: ScheduleState): number | null {
  if (!visible) return null;
  if (blockedUntil !== null && blockedUntil > now) return blockedUntil - now;
  const searching = isSearching(now, pushedAt, newRunSeen);
  if (!searching && active === 'none' && refused) return null;
  if (!signedIn) return searching || active !== 'none' ? PUBLIC_MS : PUBLIC_IDLE_MS;
  if (searching) return AFTER_PUSH_MS;
  if (away && active === 'none') return AWAY_MS;
  return active === 'mine' || (active === 'others' && view === 'tab') ? RUNNING_MS : IDLE_MS;
}

/** After a rate limit that doesn't say when it ends. */
const RATE_LIMIT_MS = 60_000;
/** GitHub's limits are per hour; a later time is a server's mistake. */
const MAX_RATE_LIMIT_MS = 3_600_000;

/** When a forge that refused a request for its limit takes them again. */
export function rateLimitEnd({ resetAt }: Pick<ForgeError, 'resetAt'>): number {
  return Math.min(resetAt ?? Date.now() + RATE_LIMIT_MS, Date.now() + MAX_RATE_LIMIT_MS);
}
