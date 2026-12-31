import type { GitService } from '../git/git-service';
import type { OperationType } from '../git/types';
import type { CompletedOperation, ExtensionMessage } from '../utils/message-bus';
import { createLimiter } from '../utils/map-limit';
import { conflictFileStatuses, readConflictState } from './conflict-state';

export interface ConflictHost {
  readonly gitService: GitService;
  readonly repoPath: string;
  post(msg: ExtensionMessage): void;
  postOperationComplete(operation: CompletedOperation): void;
}

/** Keeps the webview's conflict UI in step with the repository. */
export class ConflictView {
  /** Every file of the conflict on screen, the resolved ones included. */
  files: string[] = [];
  /** One look at the repository at a time: one that ends late would otherwise
   *  put a conflict back on screen that a later one saw resolved. */
  private readonly inTurn = createLimiter(1);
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
  show(): Promise<{ type: OperationType | null } | null> {
    return this.inTurn(async () => {
      const known = this.files;
      const conflictFiles = await this.host.gitService.getConflictFiles();
      if (conflictFiles.length === 0) return null;
      const opState = await this.host.gitService.getOperationState();
      if (!this.endedSince(known)) {
        this.files = conflictFiles;
        this.postFiles(opState.type, conflictFiles);
      }
      return opState;
    });
  }

  /** Say again which of the files on screen are resolved, or that the conflict
   *  is over. Without a conflict on screen there is nothing to say. */
  update(): Promise<void> {
    return this.inTurn(async () => {
      const known = this.files;
      if (known.length === 0) return;
      const { gitService } = this.host;
      const [stillConflicting, opState] = await Promise.all([gitService.getConflictFiles(), gitService.getOperationState()]);
      if (this.endedSince(known)) return;
      if (!opState.type && stillConflicting.length === 0) {
        // Ended elsewhere, or the last file conflicting with local changes was staged.
        this.files = [];
        this.host.postOperationComplete('merge');
      } else {
        this.postFiles(opState.type, stillConflicting);
      }
    });
  }

  /** Show, update or dismiss the conflict UI from what the repository holds
   *  now, for a merge, rebase, ... started or ended outside the panel. */
  sync(): Promise<void> {
    return this.inTurn(async () => {
      const known = this.files;
      const state = await readConflictState(this.host.gitService, this.host.repoPath, known);
      if (this.endedSince(known)) return;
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
    });
  }

  /** Whether `files` was set anew since it was `known`. Within a turn only an
   *  operation ended here or a move to another repository does that, and what
   *  was read before says nothing any more. */
  private endedSince(known: string[]): boolean {
    return this.files !== known;
  }

  private postFiles(operation: OperationType | null, stillConflicting: string[]): void {
    this.host.post({
      type: 'conflictData',
      payload: { operation: operation ?? 'local-changes', files: conflictFileStatuses(this.files, stillConflicting) },
    });
  }
}
