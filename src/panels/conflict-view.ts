import type { GitService } from '../git/git-service';
import type { OperationType } from '../git/types';
import type { CompletedOperation, ExtensionMessage } from '../utils/message-bus';
import { conflictFileStatuses, readConflictState } from './conflict-state';

export interface ConflictHost {
  readonly gitService: GitService;
  readonly repoPath: string;
  readonly repoToken: number;
  post(msg: ExtensionMessage): void;
  postOperationComplete(operation: CompletedOperation): void;
}

/** Keeps the webview's conflict UI in step with the repository. */
export class ConflictView {
  /** Every file of the conflict on screen, the resolved ones included. */
  files: string[] = [];
  /** Whether the webview was told of an operation paused without a conflict. */
  private pauseShown = false;

  constructor(private readonly host: ConflictHost) {}

  /** Forget what is on screen: the panel moved to another repository. */
  reset(): void {
    this.files = [];
    this.pauseShown = false;
  }

  /** Open the conflict UI for the files that conflict now, if any, and
   *  say which operation stopped at them (null when nothing conflicts). */
  async show(): Promise<{ type: OperationType | null } | null> {
    const conflictFiles = await this.host.gitService.getConflictFiles();
    if (conflictFiles.length === 0) return null;
    this.files = conflictFiles;
    const opState = await this.host.gitService.getOperationState();
    this.host.post({
      type: 'conflictData',
      payload: { operation: opState.type ?? 'local-changes', files: conflictFileStatuses(conflictFiles, conflictFiles) },
    });
    return opState;
  }

  /** Show, update or dismiss the conflict UI from what the repository holds
   *  now, for a merge, rebase, ... started or ended outside the panel. */
  async sync(): Promise<void> {
    const repoGeneration = this.host.repoToken;
    const state = await readConflictState(this.host.gitService, this.host.repoPath, this.files);
    // Read for a repo the panel has since left.
    if (repoGeneration !== this.host.repoToken) return;
    switch (state.kind) {
      case 'conflict':
        // New or updated conflict (merge/rebase started externally or in progress).
        this.files = state.known;
        this.pauseShown = false;
        this.host.post({ type: 'conflictData', payload: { operation: state.operation, files: state.files } });
        break;
      case 'paused':
        this.files = [];
        this.pauseShown = true;
        this.host.post({ type: 'operationPaused', payload: { operation: state.operation } });
        break;
      case 'ended':
        // Completed or aborted elsewhere: dismiss the conflict UI.
        this.files = [];
        this.pauseShown = false;
        this.host.postOperationComplete('merge');
        break;
      case 'none':
        // The pause it showed was continued or aborted elsewhere.
        if (this.pauseShown) this.host.postOperationComplete('merge');
        this.pauseShown = false;
        break;
    }
  }
}
