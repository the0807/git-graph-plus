import { t, type I18nKey } from './i18n/index.svelte';
import type { OperationType } from './types';

const CONFLICT_OP_KEYS: Record<OperationType, I18nKey> = {
  merge: 'conflict.op.merge',
  rebase: 'conflict.op.rebase',
  am: 'conflict.op.am',
  revert: 'conflict.op.revert',
  'cherry-pick': 'conflict.op.cherryPick',
  squash: 'conflict.op.squash',
};

/** The localized name of an operation in progress. */
export function conflictOpLabel(operation: OperationType): string {
  return t(CONFLICT_OP_KEYS[operation]);
}
