import type { ExtensionMessage } from './vscode-api';

type CompletedOperation = Extract<ExtensionMessage, { type: 'operationComplete' }>['payload']['operation'];

/**
 * Completed operations that write no reflog entry: tags (which keep no
 * reflog), remotes' settings, user details, LFS locks, a copied hash, and
 * changes to the working tree alone. The Reflog view reloads after any other
 * one; reloading after these would re-run `git reflog` for nothing.
 */
const NO_REFLOG: ReadonlySet<CompletedOperation> = new Set<CompletedOperation>([
  'copied', 'createTag', 'deleteTag', 'deleteRemoteTag', 'pushTag', 'pushAllTags',
  'addRemote', 'setRemoteUrl', 'setUserDetails', 'removeUserDetails',
  'lfsLock', 'lfsUnlock', 'restoreStashFiles', 'reverseCommitChanges',
]);

export function touchesReflog(operation: CompletedOperation): boolean {
  return !NO_REFLOG.has(operation);
}
