/** `cat-file --batch(-check)`'s header line for a found object: `<oid> <type> <size>`. */
export const CAT_FILE_FOUND_RE = /^[0-9a-f]+ (\S+) (\d+)$/;

/**
 * One result per name sent to `git cat-file --batch-check`, in order: the
 * object's type and size, or null when git printed `<name> missing`,
 * `<name> ambiguous` or anything else that isn't a found object. The single
 * reading of that output, for every caller.
 */
export function parseBatchCheck(out: string, count: number): Array<{ type: string; size: number } | null> {
  const lines = out.split('\n');
  return Array.from({ length: count }, (_, i) => {
    const m = CAT_FILE_FOUND_RE.exec(lines[i] ?? '');
    return m ? { type: m[1], size: Number(m[2]) } : null;
  });
}
