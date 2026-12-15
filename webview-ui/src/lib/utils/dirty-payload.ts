import type { LocalChangesChoice } from '../../../../src/utils/modal-defaults';

/** The local-changes part of a checkout/createBranch/fastForward/drag message. */
export type DirtyPayload = { localChanges?: LocalChangesChoice };

/** The payload for a dirty-handling choice; a clean tree needs no handling, so it yields `{}`. */
export function dirtyPayload(option: LocalChangesChoice, dirty: boolean): DirtyPayload {
  return dirty ? { localChanges: option } : {};
}
