import type { TagRemotes } from '../../../src/git/types';
import { ALL_REMOTES } from './remote-address';
import { branchStore } from './stores/branches.svelte';

/** The remote a tag modal pushes to or deletes from: the one git pushes the
 *  current branch to (or `initial`) until another one, or all, is picked. */
export class TagRemoteChoice {
  // Null until picked: the remotes may arrive after the modal opened.
  private picked = $state<string | null>(null);
  readonly names = $derived(branchStore.remotes.map(r => r.name));
  /** The dropdown's value: a remote's name or ALL_REMOTES. */
  readonly value = $derived(
    this.picked !== null && (this.picked === ALL_REMOTES || this.names.includes(this.picked))
      ? this.picked
      : branchStore.currentPushRemote ?? ALL_REMOTES
  );
  /** The one remote chosen, or undefined for all. */
  readonly remote = $derived(this.value === ALL_REMOTES ? undefined : this.value);
  readonly targets = $derived(this.remote === undefined ? this.names : [this.remote]);

  constructor(initial: string | null = null) {
    this.picked = initial;
  }

  pick(value: string): void {
    this.picked = value;
  }

  /** For a message to the host. */
  get payload(): TagRemotes {
    return this.remote === undefined ? {} : { remote: this.remote };
  }
}
