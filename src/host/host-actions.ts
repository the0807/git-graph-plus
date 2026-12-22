import type { GitService } from '../git/git-service';
import type { EditorHost } from '../panels/open-in-editor';

/** A file's change to show: a commit against its parent, or between two refs. */
export type DiffTarget = { file: string; oldPath?: string } & (
  | { commitHash: string }
  | { from: string; to: string }
);

/** What the editor around Git Graph+ does its own way (VS Code, Orca). */
export interface HostActions {
  /** The working-tree file, or its content at `ref` when it is gone. */
  openFile(host: EditorHost, file: string, ref?: string): Promise<void>;
  openDiff(host: EditorHost, target: DiffTarget): Promise<void>;
  openStashDiff(git: GitService, stash: { index: number; hash: string; message?: string }): Promise<void>;
  openConflictFile(fullPath: string): Promise<void>;
  openWorktree(path: string): Promise<void>;
  revealInFileManager(fullPath: string): Promise<void>;
  /** Ask where to save `name`, starting in `folder`. latin1 keeps a patch's bytes. */
  saveFile(file: { folder: string; name: string; content: string; encoding: 'latin1' }): Promise<void>;
  /** Null when the user cancels. The method is null without a folder dialog. */
  readonly pickFolder: ((from: string | undefined) => Promise<string | null>) | null;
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
