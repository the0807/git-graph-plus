// What a reflog entry's message says was done ("commit (amend): fix x",
// "checkout: moving from a to b"), for the Reflog view's badges and filter.

const ACTION_COLORS: Record<string, string> = {
  commit: 'var(--action-green)',
  checkout: 'var(--action-blue)',
  rebase: 'var(--action-purple)',
  reset: 'var(--action-red)',
  merge: 'var(--action-orange)',
  revert: 'var(--action-magenta)',
  pull: 'var(--action-cyan)',
  'cherry-pick': 'var(--action-lime)',
  stash: 'var(--action-yellow)',
};

/** The badge colour of an action. */
export function reflogActionColor(type: string): string {
  return ACTION_COLORS[type] ?? 'var(--action-neutral)';
}

/** The action a message starts with: a known one, else the text before the first ':'. */
export function reflogActionType(message: string): string {
  for (const key of Object.keys(ACTION_COLORS)) {
    if (message.startsWith(key)) return key;
  }
  return message.split(':')[0] ?? 'other';
}

/** The action, its badge colour, and a parenthesised sub-action ("amend" in "commit (amend)"). */
export function reflogAction(message: string): { type: string; color: string; subType?: string } {
  const type = reflogActionType(message);
  const subType = message.match(/^[^(:]+\(([^)]+)\)/)?.[1];
  return { type, color: reflogActionColor(type), subType };
}

/** The message after its "action: " prefix. */
export function reflogDisplayMessage(message: string): string {
  const idx = message.indexOf(':');
  return idx >= 0 ? message.substring(idx + 2) : message;
}
