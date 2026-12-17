import type { ExtensionMessage } from './vscode-api';

type CompletedOperation = Extract<ExtensionMessage, { type: 'operationComplete' }>['payload']['operation'];

/**
 * The completed operations that can leave no conflict and no paused rebase
 * behind: the continue/abort that ends one, the watcher's `merge` when it
 * sees the conflict resolved outside the panel, and the operations that only
 * succeed when none is in progress. Any other one (a copied hash, a fetch, a
 * new tag) must keep the conflict or pause banner up: the host doesn't send
 * the conflict again after it.
 */
const ENDING: ReadonlySet<CompletedOperation> = new Set<CompletedOperation>([
  'continue', 'abort', 'merge', 'rebase', 'interactiveRebase', 'cherryPick', 'revert',
  'reset', 'pull', 'checkout', 'stashApply', 'stashBranch', 'amendCommit',
  'commitFixup', 'commitSquash', 'commitAmendFixup', 'flow-finish',
]);

export function endsConflict(operation: CompletedOperation): boolean {
  return ENDING.has(operation);
}
