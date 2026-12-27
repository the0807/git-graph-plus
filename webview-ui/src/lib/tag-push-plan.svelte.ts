import type { TagPush, TagPushCheck } from '../../../src/git/types';
import { trackedOnRemote } from '../../../src/git/upstream-ref';
import { branchStore } from './stores/branches.svelte';
import { requestFromHost } from './utils/host-request';

/** What a tag modal is about to push. */
interface TagPushTarget {
  /** The tagged commit, or a ref on it. */
  commit: string;
  /** The remotes it goes to; none when nothing is pushed. */
  remotes: readonly string[];
  /** The one remote chosen, or undefined for all. */
  remote: string | undefined;
}

const CHECK_TIMEOUT_MS = 30_000;

/** A tag's push and the commits its remotes lack. Create it while a component
 *  sets up: it looks again whenever `target` changes. */
export class TagPushPlan {
  // Null until known.
  private check = $state<TagPushCheck | null>(null);
  private pickedBranch = $state<string | null>(null);
  /** The box to push the commits first, which counts only while it is offered. */
  commitsFirstChecked = $state(false);
  readonly missingOn = $derived(this.check?.missingOn ?? []);

  constructor(private readonly target: () => TagPushTarget) {
    // A string, so a refresh of the branches that changes nothing asks nothing.
    const key = $derived(JSON.stringify([target().commit, target().remotes]));
    $effect(() => {
      const [commit, remotes] = JSON.parse(key) as [string, string[]];
      this.check = null;
      if (remotes.length === 0) return;
      const req = requestFromHost('tagPushCheck', requestId => ({ type: 'checkTagPush', payload: { requestId, commit, remotes } }), CHECK_TIMEOUT_MS);
      // Without an answer in time there is no warning, as when git fails.
      req.promise.then(answer => { this.check = answer; }, () => {});
      return req.cancel;
    });
  }

  /** The branches to pick from to push the commits; none when that isn't
   *  offered. The one checked out needs no picking. Only for one remote: to
   *  all of them the branch would also go where it isn't meant to. */
  get branches(): string[] {
    if (this.target().remote === undefined || this.missingOn.length === 0) return [];
    const branches = this.check?.branches ?? [];
    const current = branchStore.currentBranch?.name;
    return current !== undefined && branches.includes(current) ? [current] : branches;
  }

  /** The branch whose commits are pushed first, if they are. */
  get branch(): string | undefined {
    const { branches } = this;
    return branches.find(b => b === this.pickedBranch) ?? branches[0];
  }

  pickBranch(name: string): void {
    this.pickedBranch = name;
  }

  get commitsFirst(): boolean {
    return this.commitsFirstChecked && this.branch !== undefined;
  }

  /** For a message to the host. */
  get payload(): TagPush {
    const { remote } = this.target();
    if (remote === undefined) return {};
    const { branch } = this;
    if (!this.commitsFirst || branch === undefined) return { remote };
    const info = branchStore.localBranches.find(b => b.name === branch);
    const tracked = trackedOnRemote(info, branchStore.remotes.map(r => r.name))?.remote;
    return { remote, commitsFirst: { branch, toUpstream: tracked === remote && (info?.pushRemote ?? remote) === remote } };
  }
}
