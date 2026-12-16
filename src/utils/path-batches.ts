/** Keeps each command line well under Windows' 32k-character limit. */
const MAX_PATHSPEC_CHARS = 8000;

/**
 * `paths` split into groups whose joined length stays under
 * {@link MAX_PATHSPEC_CHARS}, for git commands that take paths as arguments.
 * A single path longer than that still gets a group of its own.
 */
export function pathBatches(paths: readonly string[]): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  let length = 0;
  for (const p of paths) {
    if (batch.length > 0 && length + p.length > MAX_PATHSPEC_CHARS) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(p);
    length += p.length + 1;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}
