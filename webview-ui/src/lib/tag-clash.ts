import type { TagClash, TagCommit, TagReplacement } from '../../../src/git/types';
import { dateFormatStore } from './stores/date-format.svelte';

/** A tag as one remote has it, next to the local one. */
export interface TagChoice {
  name: string;
  remote: string;
  local: TagCommit | null;
  theirs: TagCommit | null;
  /** The side whose commit is newer, when both are known and it isn't the same day and time. */
  newer: 'local' | 'remote' | null;
  /** Both are on one commit: only the tag objects differ. */
  sameCommit: boolean;
}

/** The date shown for the commit of a tag. */
export const tagCommitDate = (commit: TagCommit): string => dateFormatStore.pick(commit.authorDate, commit.committerDate);

function newerSide(local: TagCommit | null, theirs: TagCommit | null): TagChoice['newer'] {
  const diff = local && theirs ? Date.parse(tagCommitDate(theirs)) - Date.parse(tagCommitDate(local)) : 0;
  if (!diff) return null; // also NaN, for a date that can't be read
  return diff > 0 ? 'remote' : 'local';
}

/** One choice per tag and remote that has it elsewhere. */
export function tagChoices(clashes: readonly TagClash[]): TagChoice[] {
  return clashes.flatMap(({ name, local, remotes }) => remotes.map(({ remote, commit }): TagChoice => ({
    name, remote, local: local.commit, theirs: commit,
    newer: newerSide(local.commit, commit),
    sameCommit: local.commit !== null && local.commit.hash === commit?.hash,
  })));
}

/** What to move for the remote `picked` per tag name. */
export function tagReplacements(clashes: readonly TagClash[], picked: ReadonlyMap<string, string>): TagReplacement[] {
  return clashes.flatMap(({ name, local, remotes }) => {
    const side = remotes.find(r => r.remote === picked.get(name));
    return side ? [{ name, from: local.oid, to: side.oid }] : [];
  });
}
