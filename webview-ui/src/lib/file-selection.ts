/** A file list's selection: the files picked for multi-file actions, and the
 *  one whose diff is shown (null for none). */
export interface FileSelection {
  selected: ReadonlySet<string>;
  current: string | null;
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
