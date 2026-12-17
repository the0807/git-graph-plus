// Initial choices of each modal (gitGraphPlus.defaults.*). Shared by the
// extension host, which reads the settings, and the webview, which uses the
// defaults until the host's values arrive. Must not import vscode.

import type { ForceMode, ResetMode } from '../git/types';

/**
 * What to do with uncommitted changes before switching the working tree:
 * carry them over (`checkout --merge`), set them aside in a stash (untracked
 * files included), or throw away the changes to tracked files (`reset --hard`
 * + `checkout --force`; untracked files stay, as with `git checkout -f`).
 */
export type LocalChangesChoice = 'keep' | 'stash' | 'discard';

/** The Push modal's force choice: none, or a force mode. */
export type PushForceChoice = 'none' | ForceMode;

export interface ModalDefaults {
  push: { force: PushForceChoice; setUpstream: boolean; allTags: boolean };
  pull: { rebase: boolean; stash: boolean };
  fetch: { allRemotes: boolean };
  merge: { mode: 'default' | 'no-ff' | 'squash'; pushAfter: boolean; deleteSource: boolean };
  rebase: { autostash: boolean; pushAfter: boolean };
  amend: { keepMessage: boolean; resetDate: boolean; resetAuthor: boolean; only: boolean; pushAfter: boolean };
  checkout: { dirty: LocalChangesChoice };
  checkoutRemote: { dirty: LocalChangesChoice };
  createBranch: { checkout: boolean; publish: boolean };
  createTag: { push: boolean };
  cherryPick: { noCommit: boolean; pushAfter: boolean };
  revert: { noCommit: boolean; pushAfter: boolean };
  reset: { mode: ResetMode };
  stashSave: { includeUntracked: boolean; keepIndex: boolean };
  deleteBranch: { force: boolean; deleteRemote: boolean };
  deleteTag: { deleteRemote: boolean };
  removeWorktree: { deleteBranch: boolean; forceDeleteBranch: boolean };
}

export const DEFAULT_MODAL_DEFAULTS: ModalDefaults = {
  push: { force: 'none', setUpstream: true, allTags: false },
  pull: { rebase: true, stash: false },
  fetch: { allRemotes: false },
  merge: { mode: 'default', pushAfter: false, deleteSource: false },
  rebase: { autostash: false, pushAfter: false },
  amend: { keepMessage: true, resetDate: false, resetAuthor: false, only: false, pushAfter: false },
  checkout: { dirty: 'keep' },
  checkoutRemote: { dirty: 'keep' },
  createBranch: { checkout: true, publish: false },
  createTag: { push: true },
  cherryPick: { noCommit: false, pushAfter: false },
  revert: { noCommit: false, pushAfter: false },
  reset: { mode: 'mixed' },
  stashSave: { includeUntracked: true, keepIndex: false },
  deleteBranch: { force: false, deleteRemote: false },
  deleteTag: { deleteRemote: false },
  removeWorktree: { deleteBranch: false, forceDeleteBranch: false },
};

/** The values each choice field accepts; anything else falls back. Checked
 *  against the settings' enums in package.json by the tests. */
export const MODAL_DEFAULT_ENUMS = {
  'push.force': ['none', 'with-lease', 'force'],
  'merge.mode': ['default', 'no-ff', 'squash'],
  'checkout.dirty': ['keep', 'stash', 'discard'],
  'checkoutRemote.dirty': ['keep', 'stash', 'discard'],
  'reset.mode': ['soft', 'mixed', 'hard'],
} as const satisfies Record<string, readonly string[]>;

/**
 * Normalizes a raw (possibly partial or malformed) defaults object from the
 * settings into a full ModalDefaults: a missing or invalid field takes its
 * DEFAULT_MODAL_DEFAULTS value. A choice field must be one of its
 * MODAL_DEFAULT_ENUMS values; a boolean field must be a real boolean.
 */
export function resolveModalDefaults(raw: unknown): ModalDefaults {
  const result = structuredClone(DEFAULT_MODAL_DEFAULTS);
  if (!raw || typeof raw !== 'object') return result;
  const enums: Record<string, readonly string[]> = MODAL_DEFAULT_ENUMS;
  for (const modal of Object.keys(result) as (keyof ModalDefaults)[]) {
    const rawModal = (raw as Record<string, unknown>)[modal];
    if (!rawModal || typeof rawModal !== 'object') continue;
    const target = result[modal] as Record<string, unknown>;
    for (const field of Object.keys(target)) {
      const value = (rawModal as Record<string, unknown>)[field];
      const allowed = enums[`${modal}.${field}`];
      if (allowed) {
        if (typeof value === 'string' && allowed.includes(value)) target[field] = value;
      } else if (typeof value === 'boolean') {
        target[field] = value;
      }
    }
  }
  return result;
}
