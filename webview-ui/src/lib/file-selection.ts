/** A file list's selection: the files picked for multi-file actions, and the
 *  one whose diff is shown (null for none). */
export interface FileSelection {
  selected: ReadonlySet<string>;
  current: string | null;
}

/** Shift-click on `path`: every file from `anchor` to it, in `order` (the
 *  files as listed). Without a listed anchor, just the file. */
export function selectFileRange(order: readonly string[], anchor: string | null, path: string): Set<string> {
  const to = order.indexOf(path);
  const from = anchor === null ? -1 : order.indexOf(anchor);
  if (from < 0 || to < 0) return new Set([path]);
  return new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1));
}

/**
 * Ctrl/Cmd-click on `path`: add it to the selection and show it, or take it
 * out and move the shown diff to the last file still selected (or none).
 */
export function toggleFileSelection({ selected, current }: FileSelection, path: string): { selected: Set<string>; current: string | null } {
  const next = new Set(selected);
  if (next.has(path)) {
    next.delete(path);
    if (current === path) current = next.size > 0 ? [...next][next.size - 1] : null;
    return { selected: next, current };
  }
  next.add(path);
  return { selected: next, current: path };
}
