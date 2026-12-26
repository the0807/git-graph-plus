import { createHash } from 'crypto';
import type * as vscode from 'vscode';
import { HEADS_PREFIX, REMOTES_PREFIX } from '../git/ref-names';
import type { SavedUiPrefs } from '../git/types';
import { AvatarCache } from '../services/avatar-cache';
import { pathKey } from '../utils/path';
import { resolveUiPrefs } from '../utils/ui-prefs';

const UI_PREFS_KEY = 'gitGraphPlus.uiPrefs';

/** A key per repository: VS Code's windows share the storage, and one saving a
 *  list for all of them would undo what another saved. Hashed, as a path can
 *  hold any character. */
const pinnedBranchesKey = (repoPath: string) =>
  `gitGraphPlus.pinnedBranches.${createHash('sha1').update(pathKey(repoPath)).digest('hex')}`;

/** The branches in a list from storage or the webview, each once. */
function branchRefs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((ref): ref is string =>
    typeof ref === 'string' && (ref.startsWith(HEADS_PREFIX) || ref.startsWith(REMOTES_PREFIX))))];
}

/** What outlives a panel: the avatars, the view preferences and the pinned branches. */
class PanelStorage {
  private avatarCacheDir: string | null = null;
  // Shared across panels in this extension host. The on-disk cache lives under
  // globalStorage so every VS Code window reuses the same avatars instead of
  // each one re-fetching from gravatar.com (issue #38).
  private avatarCache: AvatarCache | null = null;
  private globalState: vscode.Memento | null = null;

  setAvatarCacheDir(dir: string): void {
    this.avatarCacheDir = dir;
  }

  setGlobalState(memento: vscode.Memento): void {
    this.globalState = memento;
  }

  get avatars(): AvatarCache {
    this.avatarCache ??= new AvatarCache(this.avatarCacheDir);
    return this.avatarCache;
  }

  readUiPrefs(): SavedUiPrefs {
    return resolveUiPrefs(this.globalState?.get<unknown>(UI_PREFS_KEY));
  }

  /** Merge changed preferences into the saved ones. The change comes from the
   *  webview: a value that isn't a known one is ignored. */
  async saveUiPrefs(change: Partial<SavedUiPrefs>): Promise<void> {
    await this.globalState?.update(UI_PREFS_KEY, resolveUiPrefs(change, this.readUiPrefs()));
  }

  /** The branches kept in the graph's leftmost lanes, in that order, as full refs. */
  readPinnedBranches(repoPath: string): string[] {
    return branchRefs(this.globalState?.get<unknown>(pinnedBranchesKey(repoPath)));
  }

  async savePinnedBranches(repoPath: string, branches: unknown): Promise<void> {
    const refs = branchRefs(branches);
    await this.globalState?.update(pinnedBranchesKey(repoPath), refs.length > 0 ? refs : undefined);
  }

  /** Keep a renamed branch pinned. */
  async renamePinnedBranch(repoPath: string, oldRef: string, newRef: string): Promise<void> {
    const refs = this.readPinnedBranches(repoPath);
    if (refs.includes(oldRef)) await this.savePinnedBranches(repoPath, refs.map(ref => (ref === oldRef ? newRef : ref)));
  }
}

export const panelStorage = new PanelStorage();
