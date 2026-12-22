import type { MainPanel } from '../../src/panels/MainPanel';
import type { Visibility } from '../../src/services/repo-watcher';
import type { FrameTasks } from './frame-tasks';
import type { Chunk } from './protocol';
import { EventEmitter } from './vscode/events';
import type { PanelScope } from './vscode/scope';

/** Whether a tab or panel is in view, as it says itself. */
export class TabVisibility implements Visibility {
  visible = true;
  private readonly changed = new EventEmitter<void>();
  readonly onChange = this.changed.event;

  set(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.changed.fire();
  }
}

/** What the worker keeps for one open graph tab, or for the sidebar panel. */
export interface TabSession {
  readonly id: string;
  /** Orca's id for the tab or panel. */
  readonly tab: string;
  /** The last message posted whole. */
  posted: number;
  readonly tasks: FrameTasks;
  readonly scope: PanelScope | null;
  /** Null for the sidebar panel. */
  readonly graph: MainPanel | null;
  readonly visibility: TabVisibility;
  /** See GraphSession.receive. */
  receive(chunk: Chunk): boolean;
  dispose(): void;
}

/** Orca doesn't say when a tab closes. An open one is heard from every 20
 *  seconds, or every minute while hidden, when timers are slowed. */
export const SILENT_MS = 180_000;

/** How long a tab has to say it is there before it counts as closed. One that
 *  was only busy opens a new session when it notices. */
export const PRESENT_MS = 2_000;

/** The open graph tabs' sessions. One that goes silent is ended: its watchers
 *  and git commands would otherwise run until the worker stops. */
export class Sessions {
  private readonly open = new Map<string, { session: TabSession; timer: ReturnType<typeof setTimeout> }>();

  get(id: string): TabSession | undefined {
    return this.open.get(id)?.session;
  }

  ofTab(tab: string): TabSession | undefined {
    return this.all().find(session => session.tab === tab);
  }

  all(): TabSession[] {
    return [...this.open.values()].map(({ session }) => session);
  }

  add(session: TabSession): void {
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

  /** End the sessions of graph tabs closed since they were last heard from:
   *  what is sent to them would be lost. */
  async endClosedTabs(): Promise<void> {
    await Promise.all(this.all().filter(session => session.graph).map(async session => {
      const timer = setTimeout(() => session.dispose(), PRESENT_MS);
      await session.tasks.run({ kind: 'present' });
      clearTimeout(timer);
    }));
  }

  dispose(): void {
    for (const session of this.all()) session.dispose();
  }
}
