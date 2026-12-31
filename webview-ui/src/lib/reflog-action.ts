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

/** The parts of "action: message". An address in the action has a ':' of its
 *  own ("pull https://host/a.git main: Fast-forward"), without a space after it. */
function splitMessage(message: string): { action: string; text: string | null } {
  const at = message.search(/:(?: |$)/);
  return at < 0 ? { action: message, text: null } : { action: message.slice(0, at), text: message.slice(at + 2) };
}

/** The action a message starts with: a known one, else the text before its message. */
export function reflogActionType(message: string): string {
  for (const key of Object.keys(ACTION_COLORS)) {
    if (message.startsWith(key)) return key;
  }
  return splitMessage(message).action;
}

/** The action, its badge colour, and a parenthesised sub-action ("amend" in "commit (amend)"). */
export function reflogAction(message: string): { type: string; color: string; subType?: string } {
  const type = reflogActionType(message);
  const subType = splitMessage(message).action.match(/^[^(]+\(([^)]+)\)/)?.[1];
  return { type, color: reflogActionColor(type), subType };
}

/** The message after its "action: " prefix. */
export function reflogDisplayMessage(message: string): string {
  return splitMessage(message).text ?? message;
}
