import { logWarning } from '../../src/utils/log';
import { runInBackground } from '../../src/utils/background';
import type { MainPanel } from '../../src/panels/MainPanel';
import type { Sessions } from './sessions';
import { getConfiguration } from './vscode/config';
import { runInScope } from './vscode/scope';

/** How often it looks whether a fetch is due. This also finds a tab that was
 *  opened, shown again or moved to another repository. */
export const CHECK_MS = 5_000;
/** The longest pause after failures, unless the period itself is longer. */
const LONGEST_PAUSE_MS = 900_000;

interface Fetched {
  /** When the last fetch ended. */
  at: number;
  /** In a row: without a network or a login, each one doubles the pause. */
  failures: number;
}

/**
 * Fetches the repositories of the graph tabs in view every few minutes, as
 * VS Code's `git.autofetch` does: Orca has nothing of the kind. The tabs
 * notice what changed as with any fetch from outside.
 */
export class AutoFetch {
  /** By machine and path, not by tab: Orca unloads a tab that is out of view. */
  private readonly fetched = new Map<string, Fetched>();
  private readonly running = new Set<string>();
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly sessions: Pick<Sessions, 'all'>) {
    this.timer = setInterval(() => this.check(), CHECK_MS);
  }

  dispose(): void {
    clearInterval(this.timer);
  }

  private check(): void {
    const config = getConfiguration('gitGraphPlus');
    const mode = config.get<string>('autoFetch');
    if (mode !== 'true' && mode !== 'all') return;
    const periodMs = config.get('autoFetchPeriod', 180) * 1000;
    for (const { graph, scope, visibility } of this.sessions.all()) {
      if (!graph || !scope || !visibility.visible) continue;
      const key = `${scope.host.id}\0${graph.repoPath}`;
      if (this.running.has(key) || !this.isDue(key, periodMs)) continue;
      this.running.add(key);
      runInBackground(runInScope(scope, () => this.fetch(key, graph, mode === 'all' ? 'all' : 'default')), 'automatic fetch');
    }
  }

  private isDue(key: string, periodMs: number): boolean {
    const last = this.fetched.get(key);
    if (!last) return true;
    return Date.now() - last.at >= Math.max(periodMs, Math.min(periodMs * 2 ** last.failures, LONGEST_PAUSE_MS));
  }

  private async fetch(key: string, { gitService }: MainPanel, from: 'default' | 'all'): Promise<void> {
    try {
      // While the user fetches, pulls or pushes it is left for the next look.
      if (await gitService.fetchInBackground(from)) this.fetched.set(key, { at: Date.now(), failures: 0 });
    } catch (err) {
      const failures = (this.fetched.get(key)?.failures ?? 0) + 1;
      this.fetched.set(key, { at: Date.now(), failures });
      // Nobody asked for it, so it is only logged, and once.
      if (failures === 1) logWarning('automatic fetch failed', err);
    } finally {
      this.running.delete(key);
    }
  }
}
