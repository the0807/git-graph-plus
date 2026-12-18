import type { WebviewMessage } from './vscode-api';

/** What comparing a multi-selection asks the host for. */
export interface CompareRequest {
  /** The selection in display order (newest first), joined: a request is sent only when it changes. */
  key: string;
  ref1: string;
  ref2: string;
  message: WebviewMessage;
}

/**
 * The compare request for `selected` (2+ hashes), ordered as the graph shows
 * them. Two commits compare directly (older..newer); more show the union of
 * their changes, from the oldest one's parent to the newest.
 */
export function compareRequest(selected: readonly string[], displayOrder: readonly { hash: string }[]): CompareRequest | null {
  const idx = new Map(displayOrder.map((c, i) => [c.hash, i]));
  // A selected commit the graph no longer shows has no place in the order;
  // sorted as position 0 it would pose as the newest and swap ref1/ref2.
  const shown = selected.filter(h => idx.has(h));
  if (shown.length < 2) return null;
  const ordered = shown.sort((a, b) => idx.get(a)! - idx.get(b)!);
  const key = ordered.join(',');
  const newest = ordered[0];
  const oldest = ordered[ordered.length - 1];
  if (ordered.length === 2) {
    return { key, ref1: oldest, ref2: newest, message: { type: 'compareCommits', payload: { ref1: oldest, ref2: newest } } };
  }
  return { key, ref1: `${oldest}^`, ref2: newest, message: { type: 'getMultiCommitFiles', payload: { hashes: ordered } } };
}
