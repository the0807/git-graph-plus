import type { InteractiveRebaseMode } from './types';

/**
 * Route an interactive-rebase request to the GUI modal or the classic terminal
 * flow based on the user's mode. Keeps the branch logic out of the component so
 * it is unit-testable. A null `base` means "from the root commit" (`--root`).
 */
export function dispatchInteractiveRebase(
  base: string | null,
  mode: InteractiveRebaseMode,
  handlers: { openModal: (base: string | null) => void; runClassic: (base: string | null) => void },
): void {
  if (mode === 'classic') { handlers.runClassic(base); }
  else { handlers.openModal(base); }
}

/** How long the rebase editors wait for the commits to rebase before giving up. */
export const REBASE_COMMITS_TIMEOUT_MS = 60_000;
