import type { ConflictFileStatus, ConflictSource, OperationType, PausableOperation } from '../types';
import { getVsCodeApi } from '../vscode-api';

/** The merge, rebase, ... in progress, as its banner shows it. */
export class OperationStatus {
  conflict = $state.raw<{ operation: ConflictSource; files: ConflictFileStatus[] } | null>(null);
  paused = $state<PausableOperation | null>(null);
  /** Set while a continue/abort request is in flight. The banner stays up until
   *  the extension reports the outcome (complete, paused again, a new conflict
   *  or an error) instead of assuming success on click. */
  pending = $state.raw<{ kind: 'continue' | 'abort'; operation: OperationType } | null>(null);

  run(kind: 'continue' | 'abort', operation: OperationType): void {
    if (this.pending) return;
    this.pending = { kind, operation };
    getVsCodeApi().postMessage({ type: kind === 'continue' ? 'continueOperation' : 'abortOperation' });
  }

  clear(): void {
    this.conflict = null;
    this.paused = null;
    this.pending = null;
  }
}
