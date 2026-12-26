// Full ref names and the stash selector. Imported by the webview too, so this
// module must stay free of vscode and Node imports.

import type { Ref } from './types';

export const HEADS_PREFIX = 'refs/heads/';
export const REMOTES_PREFIX = 'refs/remotes/';
export const TAGS_PREFIX = 'refs/tags/';

/** A local branch's full ref. A short name is ambiguous when a tag (or a
 *  remote-tracking branch) shares it, and git then refuses or picks the tag. */
export function headRef(name: string): string {
  return HEADS_PREFIX + name;
}

/** A remote-tracking branch's full ref. */
export function remoteBranchRef(remote: string, branch: string): string {
  return `${REMOTES_PREFIX}${remote}/${branch}`;
}

/** A tag's full ref. `git checkout v1` picks a branch named `v1` over the tag,
 *  so a tag is checked out (and pushed) by this name. */
export function tagRef(name: string): string {
  return TAGS_PREFIX + name;
}

/** The full name of a branch or tag, which no other kind of ref can share. */
export function fullRefOf(ref: Ref): string {
  if (ref.type === 'remote-branch') return remoteBranchRef(ref.remote, ref.name);
  return ref.type === 'tag' ? tagRef(ref.name) : headRef(ref.name);
}

/** The tag a full tag ref names, or null when `ref` is not one. */
export function tagNameOf(ref: string): string | null {
  return ref.startsWith(TAGS_PREFIX) ? ref.slice(TAGS_PREFIX.length) : null;
}

/** A full ref's name without the part that says what kind of ref it is; any
 *  other name (a hash, HEAD, a short name) as it is. For showing it. */
export function shortRefName(ref: string): string {
  const prefix = [HEADS_PREFIX, REMOTES_PREFIX, TAGS_PREFIX].find(p => ref.startsWith(p));
  return prefix ? ref.slice(prefix.length) : ref;
}

/** The selector git names the stash at `index` by: `stash@{N}`. */
export function stashRef(index: number): string {
  return `stash@{${index}}`;
}

/** How a stash is named to the user: its message, else its selector. */
export function stashLabel(stash: { index: number; message?: string }): string {
  return stash.message || stashRef(stash.index);
}
