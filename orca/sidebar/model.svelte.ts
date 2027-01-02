import { uiStore } from '../../webview-ui/src/lib/stores/ui.svelte';
import { SIDEBAR_VIEWS, type ServerState, type SidebarMessage, type SidebarRow, type SidebarView } from '../worker/protocol';

/** One line of the panel: a section's name, or a row in an open section. */
export interface SidebarItem {
  key: string;
  view: SidebarView;
  /** Null for the section itself. */
  row: SidebarRow | null;
  /** From 1, as aria-level counts. */
  level: number;
  /** Undefined when there is nothing to open. */
  open: boolean | undefined;
  /** The place among its siblings, from 1, and their number. */
  position: number;
  siblings: number;
}

export const keyOf = (view: SidebarView, id: string | null) => (id === null ? view : `${view} ${id}`);

function flatten(rows: Partial<Record<SidebarView, SidebarRow[]>>, collapsed: ReadonlySet<SidebarView>): SidebarItem[] {
  const items: SidebarItem[] = [];
  SIDEBAR_VIEWS.forEach((view, at) => {
    const open = !collapsed.has(view);
    items.push({ key: keyOf(view, null), view, row: null, level: 1, open, position: at + 1, siblings: SIDEBAR_VIEWS.length });
    if (!open) return;
    /** By depth, the siblings above that are still being counted. */
    const counting: SidebarItem[][] = [];
    const close = (depth: number) => {
      for (const group of counting.splice(depth)) for (const item of group) item.siblings = group.length;
    };
    for (const row of rows[view] ?? []) {
      close(row.depth + 1);
      const group = counting[row.depth] ??= [];
      const item: SidebarItem = { key: keyOf(view, row.id), view, row, level: row.depth + 2, open: row.open, position: group.length + 1, siblings: 0 };
      group.push(item);
      items.push(item);
    }
    close(0);
  });
  return items;
}

/** What the panel shows, from the worker's messages. */
export class SidebarModel {
  /** Null while no repository is shown. */
  repo = $state<string | null>(null);
  /** The machine it is on. */
  private host: string | null = null;
  /** Why there is none; null while it is being opened. */
  problem = $state<string | null>(null);
  /** Of a workspace on a server. */
  server = $state.raw<ServerState | null>(null);
  hasUpstream = $state(true);
  /** The item to bring into view, each time another one is named. */
  revealed = $state<string | null>(null);
  private collapsed = $state.raw<ReadonlySet<SidebarView>>(new Set());
  private rows = $state.raw<Partial<Record<SidebarView, SidebarRow[]>>>({});
  readonly items = $derived(flatten(this.rows, this.collapsed));

  receive(message: SidebarMessage): void {
    if (message.type === 'sidebar.rows') {
      const { view, rows, reveal } = message;
      this.rows = { ...this.rows, [view]: rows };
      if (reveal !== undefined) this.revealed = keyOf(view, reveal);
      return;
    }
    const host = message.host ?? null;
    if (message.repo !== this.repo || host !== this.host) {
      this.rows = {};
      this.revealed = null;
    }
    this.repo = message.repo;
    this.host = host;
    this.problem = message.message ?? null;
    this.server = message.server ?? null;
    this.hasUpstream = message.hasUpstream;
    uiStore.animations = message.animations;
    this.collapsed = new Set(message.collapsed);
  }

  fail(problem: string): void {
    this.repo = null;
    this.server = null;
    this.problem = problem;
  }

  setSectionOpen(view: SidebarView, open: boolean): void {
    this.collapsed = new Set(SIDEBAR_VIEWS.filter(v => (v === view ? !open : this.collapsed.has(v))));
  }
}
