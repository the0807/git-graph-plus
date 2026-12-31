import type { Event } from 'vscode';
import type { GitService } from '../git/git-service';
import type { EditorHost } from '../panels/open-in-editor';
import type { WorktreePlace } from '../panels/panel-worktree-changes';

/** A file's change to show: a commit against its parent, between two refs
 *  (`to` null for the working tree), or what isn't committed in another worktree. */
export type DiffTarget = { file: string; oldPath?: string } & (
  | { commitHash: string }
  | { from: string; to: string | null }
  | { worktree: WorktreePlace; staged: boolean }
);

/** What the editor around Git Graph+ does its own way (VS Code, Orca). */
export interface HostActions {
  /** The working-tree file, or its content at `ref` when it is gone. */
  openFile(host: EditorHost, file: string, ref?: string): Promise<void>;
  /** Null when the editor can't be asked for a file's preview. */
  readonly preview: {
    /** The file name extensions that have one, in lower case and without the dot. */
    extensions(): string[];
    /** Fires when `extensions` may have changed. */
    readonly onDidChange: Event<void>;
    /** The file as of `ref`, or the working-tree file. */
    open(host: EditorHost, file: string, ref?: string): Promise<void>;
  } | null;
  openDiff(host: EditorHost, target: DiffTarget): Promise<void>;
  openStashDiff(git: GitService, stash: { index: number; hash: string; message?: string }): Promise<void>;
  openConflictFile(fullPath: string): Promise<void>;
  openWorktree(path: string): Promise<void>;
  revealInFileManager(fullPath: string): Promise<void>;
  /** Ask where to save `name`, starting in `folder`. latin1 keeps a patch's bytes. */
  saveFile(file: { folder: string; name: string; content: string; encoding: 'latin1' }): Promise<void>;
  /** Null when the user cancels. The method is null without a folder dialog. */
  readonly pickFolder: ((from: string | undefined) => Promise<string | null>) | null;
  /** The token of the user's github.com account in the editor, or null without
   *  one. `interactive` offers to sign in. The method is null where the editor has no accounts. */
  readonly githubSession: ((interactive: boolean) => Promise<string | null>) | null;
  /** Show a terminal in the repository, running `command` if given; null without one. */
  readonly runInTerminal: ((name: string, repoPath: string, command?: string) => void) | null;
}

let current: HostActions | null = null;

/** Called once, when the extension or plugin starts. */
export function setHostActions(actions: HostActions): void {
  current = actions;
}

export function hostActions(): HostActions {
  if (!current) throw new Error('Host actions are not set');
  return current;
}
