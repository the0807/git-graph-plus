import { worktreeIndexRef } from '../../../src/git/uncommitted';

/** Where one side of an image diff is read from: a git ref, `working` for the
 *  working tree, or one of another worktree's (git/uncommitted.ts). */
export interface ImageSide {
  ref: string;
  path: string;
}

/** What a diff compares: one commit against its parent, two refs (ref2 null =
 *  the working tree), or the staged or other changes of another worktree. */
export type ImageDiffSource =
  | { kind: 'commit'; hash: string }
  | { kind: 'compare'; ref1: string; ref2: string | null }
  | { kind: 'worktree'; head: string; row: string; staged: boolean };

/**
 * The before/after images of a changed image file. A renamed file is read
 * from its old path on the before side, where the new path doesn't exist yet.
 */
export function imageDiffSides(source: ImageDiffSource, file: string, oldFile?: string): { before: ImageSide; after: ImageSide } {
  const beforePath = oldFile ?? file;
  if (source.kind === 'commit') {
    return { before: { ref: `${source.hash}~1`, path: beforePath }, after: { ref: source.hash, path: file } };
  }
  if (source.kind === 'worktree') {
    const index = worktreeIndexRef(source.row);
    return source.staged
      ? { before: { ref: source.head, path: beforePath }, after: { ref: index, path: file } }
      : { before: { ref: index, path: beforePath }, after: { ref: source.row, path: file } };
  }
  return { before: { ref: source.ref1, path: beforePath }, after: { ref: source.ref2 ?? 'working', path: file } };
}
