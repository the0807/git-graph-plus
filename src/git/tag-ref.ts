// Full tag refs. Imported by the webview too, so this module must stay free
// of vscode and Node imports.

const TAG_PREFIX = 'refs/tags/';

/** A tag's full ref. `git checkout v1` picks a branch named `v1` over the tag,
 *  so a tag is checked out (and pushed) by this name. */
export function tagRef(name: string): string {
  return TAG_PREFIX + name;
}

/** The tag a full tag ref names, or null when `ref` is not one. */
export function tagNameOf(ref: string): string | null {
  return ref.startsWith(TAG_PREFIX) ? ref.slice(TAG_PREFIX.length) : null;
}
