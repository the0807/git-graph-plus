import { headRef } from '../../../src/git/ref-names';
import { branchStore } from './stores/branches.svelte';

/** What a new branch starts at: a branch by its full ref, as git refuses a
 *  name a tag has too; a commit or HEAD as it is. */
export const startRef = (name: string): string => (branchStore.localBranches.some(b => b.name === name) ? headRef(name) : name);
