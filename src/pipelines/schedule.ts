export interface ScheduleState {
  now: number;
  /** Something on screen shows the runs. */
  visible: boolean;
  /** Without a login the forge allows few requests. */
  signedIn: boolean;
  view: 'tab' | 'graph';
  /** Whose runs are going on: `mine` are those of the current branch and of
   *  what was just pushed; `held` ones all wait for somebody. */
  active: 'mine' | 'others' | 'held' | 'none';
  /** When a push went out whose runs are looked for. */
  pushedAt: number | null;
  newRunSeen: boolean;
  /** The forge takes no requests until then. */
  blockedUntil: number | null;
}

const AFTER_PUSH_MS = 5_000;
/** How long a push's runs are looked for: it may well start none. */
const AFTER_PUSH_LIMIT_MS = 60_000;
const RUNNING_MS = 10_000;
/** In the graph, others' runs matter less. */
const OTHERS_RUNNING_MS = 60_000;
export const HELD_MS = 300_000;
/** GitHub allows 60 requests an hour without a login: this leaves room for the
 *  jobs of the run on screen. */
export const PUBLIC_MS = 150_000;

/** Whether a push's runs are still looked for. */
export function isSearching(now: number, pushedAt: number | null, newRunSeen: boolean): boolean {
  return pushedAt !== null && !newRunSeen && now - pushedAt < AFTER_PUSH_LIMIT_MS;
}

/** Milliseconds until the next look, or null when nothing is left to follow. */
export function nextPollDelay({ now, visible, signedIn, view, active, pushedAt, newRunSeen, blockedUntil }: ScheduleState): number | null {
  if (!visible) return null;
  if (blockedUntil !== null && blockedUntil > now) return blockedUntil - now;
  let delay: number;
  if (isSearching(now, pushedAt, newRunSeen)) delay = AFTER_PUSH_MS;
  else if (active === 'none') return null;
  else if (active === 'held') delay = HELD_MS;
  else delay = active === 'mine' || view === 'tab' ? RUNNING_MS : OTHERS_RUNNING_MS;
  return signedIn ? delay : Math.max(delay, PUBLIC_MS);
}
