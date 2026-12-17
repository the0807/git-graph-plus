import type { InteractiveRebaseMode } from './types';
import { isHashLike } from './commit-hash';

/** Which interactive-rebase experience the user gets. */
export type { InteractiveRebaseMode };

/** Map a raw setting value to a valid mode, defaulting to the GUI. */
export function normalizeInteractiveRebaseMode(raw: unknown): InteractiveRebaseMode {
  return raw === 'classic' ? 'classic' : 'ui';
}

/**
 * Build the shell command for a classic `git rebase -i <base>` (or `--root`
 * when `base` is null) run in a
 * terminal. Returns null when `base` is not a commit hash - the value is
 * spliced into a shell command, so anything else is rejected as an injection
 * guard. `base` always comes from our own commit data in the normal path.
 *
 * Uses bare `git` (resolved on the terminal's PATH) rather than an absolute
 * binary path: a quoted, spaced path is parsed as a string literal in
 * PowerShell (VS Code's default Windows shell) and silently never runs. Bare
 * `git` works across PowerShell/bash/cmd, and a missing git surfaces a visible
 * "command not found" instead of a silent no-op.
 */
export function buildClassicRebaseCommand(base: string | null): string | null {
  // null = rebase from the root commit (#129).
  if (base === null) { return 'git rebase -i --root'; }
  if (!isHashLike(base, 4)) { return null; }
  return `git rebase -i ${base}`;
}
