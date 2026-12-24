import type { TodoEntry } from './rebase-todos';

type Action = TodoEntry['action'];

/** What can be done with a commit in an interactive rebase. */
export const REBASE_ACTIONS: Array<{ value: Action; icon: string; label: string; color: string }> = [
  { value: 'pick', icon: 'check', label: 'Pick', color: 'var(--action-green)' },
  { value: 'reword', icon: 'edit', label: 'Reword', color: 'var(--action-blue)' },
  { value: 'edit', icon: 'debug-pause', label: 'Edit', color: 'var(--action-purple)' },
  { value: 'squash', icon: 'fold', label: 'Squash', color: 'var(--action-orange)' },
  { value: 'fixup', icon: 'fold-down', label: 'Fixup', color: 'var(--action-orange)' },
  { value: 'drop', icon: 'trash', label: 'Drop', color: 'var(--action-red)' },
];

export function rebaseActionInfo(action: Action) {
  return REBASE_ACTIONS.find(a => a.value === action) ?? REBASE_ACTIONS[0];
}

// Single-key shortcuts → rebase action for the selected row.
export const REBASE_ACTION_KEYS: Record<string, Action> = {
  p: 'pick', r: 'reword', e: 'edit', s: 'squash', f: 'fixup', d: 'drop',
};
