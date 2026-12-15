// The uncommitted view lists a path once per side, so a row (and its folder
// expansion state) is keyed by side and path: "staged:src/a.ts".

const STAGED = 'staged:';
const UNSTAGED = 'unstaged:';

/** Row key of an uncommitted file or folder: one path can be both staged and unstaged. */
export function uncommittedKey(path: string, staged: boolean): string {
  return (staged ? STAGED : UNSTAGED) + path;
}

/** The side and path of a key from `uncommittedKey`; any other string is an unstaged path. */
export function parseUncommittedKey(key: string): { path: string; staged: boolean } {
  if (key.startsWith(STAGED)) return { path: key.slice(STAGED.length), staged: true };
  if (key.startsWith(UNSTAGED)) return { path: key.slice(UNSTAGED.length), staged: false };
  return { path: key, staged: false };
}
