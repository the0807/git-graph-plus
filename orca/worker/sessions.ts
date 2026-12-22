import type { GraphSession } from './session';

/** Orca doesn't say when a tab closes. An open one is heard from every 20
 *  seconds, or every minute while hidden, when timers are slowed. */
export const SILENT_MS = 180_000;

/** The open graph tabs' sessions. One that goes silent is ended: its watchers
 *  and git commands would otherwise run until the worker stops. */
export class Sessions {
  private readonly open = new Map<string, { session: GraphSession; timer: ReturnType<typeof setTimeout> }>();

  get(id: string): GraphSession | undefined {
    return this.open.get(id)?.session;
  }

  ofTab(tab: string): GraphSession | undefined {
    return this.all().find(session => session.tab === tab);
  }

  all(): GraphSession[] {
    return [...this.open.values()].map(({ session }) => session);
  }

  add(session: GraphSession): void {
    this.open.set(session.id, { session, timer: setTimeout(() => session.dispose(), SILENT_MS) });
  }

  /** A session calls this when it ends. */
  remove(id: string): void {
    clearTimeout(this.open.get(id)?.timer);
    this.open.delete(id);
  }

  /** The tab is still there. */
  heard(id: string): void {
    this.open.get(id)?.timer.refresh();
  }

  dispose(): void {
    for (const session of this.all()) session.dispose();
  }
}
