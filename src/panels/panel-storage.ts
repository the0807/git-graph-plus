import type * as vscode from 'vscode';
import type { SavedUiPrefs } from '../git/types';
import { AvatarCache } from '../services/avatar-cache';
import { resolveUiPrefs } from '../utils/ui-prefs';

const UI_PREFS_KEY = 'gitGraphPlus.uiPrefs';

/** What outlives a panel: the avatars and the view preferences. */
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
}

export const panelStorage = new PanelStorage();
