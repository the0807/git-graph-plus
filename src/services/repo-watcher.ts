import type * as vscode from 'vscode';
import { currentRepoHost } from '../git/current-host';
import { localRepoHost } from '../git/local-repo-host';
import type { RepoChange } from '../git/types';
import { FileWatcher, type IgnoredPathsCheck } from './file-watcher';
import { RepoPoller } from './repo-poller';

/** Tells when a repository changes. */
export interface RepoWatcher extends vscode.Disposable {
  /** Off while the user has automatic refresh turned off. */
  enabled: boolean;
  /** Called when the panel refreshes after its own git operation: the ref
   *  changes that made are not reported. */
  suppress(): void;
}

/** Whether what shows the repository is in view. */
export interface Visibility {
  readonly visible: boolean;
  onChange(listener: () => void): vscode.Disposable;
}

export interface RepoWatcherOptions {
  /** See FileWatcher. */
  refsOnly?: boolean;
  ignoredPaths?: IgnoredPathsCheck;
  /** Whether another one looks at the same repository now, and its owner passes
   *  on what it finds: then this one needn't ask a server too. */
  covered?: () => boolean;
  visibility: Visibility;
}

export function createRepoWatcher(repoPath: string, onChange: (what: RepoChange) => void, options: RepoWatcherOptions): RepoWatcher {
  return currentRepoHost().id === localRepoHost.id
    ? new FileWatcher(repoPath, onChange, options)
    : new RepoPoller(repoPath, onChange, options);
}
