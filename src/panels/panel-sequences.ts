import { SequenceGuard } from '../utils/sequence-guard';

/** The stale-response guards of a graph panel, one per kind of request
 *  whose late answer must not overwrite a newer one. `commitFiles` covers
 *  every request that fills the details file list: a commit's files, a
 *  compare and a multi-commit selection. */
export function createPanelSequences() {
  return {
    log: new SequenceGuard(),
    reflog: new SequenceGuard(),
    stats: new SequenceGuard(),
    commitFiles: new SequenceGuard(),
    fileDiff: new SequenceGuard(),
    /** The staged/unstaged lists, asked for again after every repo change. */
    uncommitted: new SequenceGuard(),
  };
}

export type PanelSequences = ReturnType<typeof createPanelSequences>;
