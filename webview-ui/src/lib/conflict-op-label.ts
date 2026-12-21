import { t, type I18nKey } from './i18n/index.svelte';
import type { ConflictSource } from './types';

const CONFLICT_OP_KEYS: Record<ConflictSource, I18nKey> = {
  merge: 'conflict.op.merge',
  rebase: 'conflict.op.rebase',
  am: 'conflict.op.am',
  revert: 'conflict.op.revert',
  'cherry-pick': 'conflict.op.cherryPick',
  squash: 'conflict.op.squash',
  'local-changes': 'conflict.op.localChanges',
};

/** The localized name of what a conflict or a pause comes from. */
export function conflictOpLabel(operation: ConflictSource): string {
  return t(CONFLICT_OP_KEYS[operation]);
}
