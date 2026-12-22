import { currentRepoHost } from '../../src/git/current-host';
import { logWarning } from '../../src/utils/log';
import { samePath } from '../../src/utils/path';
import type { JsonValue, StorageApi } from './orca-api';
import { LOCAL } from './place';
import { SIDEBAR_VIEWS, type SidebarView } from './protocol';

export interface SidebarLayout {
  collapsed: SidebarView[];
  /** Ids of the rows folded open. */
  opened: string[];
}

const KEY = 'sidebar';
const KEPT_REPOS = 20;

/** As VS Code first shows them. */
const initialLayout = (): SidebarLayout => ({ collapsed: SIDEBAR_VIEWS.filter(view => view !== 'branches'), opened: [] });

type Entry = SidebarLayout & { host: string; repo: string };

/** Called for a repository of the machine the code runs for. */
const isOf = (repo: string) => ({ host, repo: other }: Entry) => host === currentRepoHost().id && samePath(other, repo);

function toEntry(value: JsonValue): Entry[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const { host = LOCAL, repo, collapsed, opened } = value;
  if (typeof host !== 'string' || typeof repo !== 'string' || !Array.isArray(collapsed) || !Array.isArray(opened)) return [];
  return [{ host, repo, collapsed: SIDEBAR_VIEWS.filter(view => collapsed.includes(view)), opened: opened.filter(id => typeof id === 'string') }];
}

/** Which sections and folders are open in the sidebar, for the repositories
 *  used last. */
export class SidebarLayouts {
  private constructor(private readonly storage: StorageApi, private entries: Entry[]) {}

  static async load(storage: StorageApi): Promise<SidebarLayouts> {
    const stored = await storage.get(KEY);
    return new SidebarLayouts(storage, Array.isArray(stored) ? stored.flatMap(toEntry) : []);
  }

  of(repo: string): SidebarLayout {
    const entry = this.entries.find(isOf(repo));
    return entry ? { collapsed: [...entry.collapsed], opened: [...entry.opened] } : initialLayout();
  }

  /** Never rejects: at worst the next start shows the layout before. */
  async save(repo: string, layout: SidebarLayout): Promise<void> {
    this.entries = [{ host: currentRepoHost().id, repo, ...layout }, ...this.entries.filter(entry => !isOf(repo)(entry))].slice(0, KEPT_REPOS);
    await this.storage.set(KEY, this.entries.map(e => ({ ...e }))).catch((err: unknown) => logWarning('saving the sidebar layout failed', err));
  }
}
