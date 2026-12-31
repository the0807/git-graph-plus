import { findCurrentBranch, isLocalBranch, isRemoteBranch } from '../../../../src/git/branch-kind';
import { otherWorktreeOf } from '../../../../src/git/worktree-use';
import { mainRemote, trackedOnRemote } from '../../../../src/git/upstream-ref';
import type { BranchInfo, LocalBranch, RemoteBranch, RemoteInfo, StashEntry, WorktreeInfo, ShownRefs, HeadInfo, RemoteTags } from '../types';
import { t } from '../i18n/index.svelte';
import { resetToFresh } from './reset-store';

const UNKNOWN_HEAD: HeadInfo = { detached: false, hash: '' };

class BranchStore {
  /** Still those of the repository before: the new one's are on their way. */
  outdated = $state(false);
  head = $state<HeadInfo>(UNKNOWN_HEAD);
  // Raw: the lists are only ever replaced whole, and a repository can have
  // thousands of branches and tags, each of which a deep proxy would wrap.
  branches = $state.raw<BranchInfo[]>([]);
  /** The names of the tags. */
  tags = $state.raw<string[]>([]);
  remotes = $state.raw<RemoteInfo[]>([]);
  /** Which tags are on which remote, as far as known: the host finds it out
   *  after the refs are shown. */
  remoteTags = $state.raw<RemoteTags[]>([]);
  private preferredRemote = $state<string | null>(null);
  stashes = $state.raw<StashEntry[]>([]);
  worktrees = $state.raw<WorktreeInfo[]>([]);

  // Derived so they only recompute when `branches` changes, not on every
  // access. currentBranch in particular is read many times while building a
  // single context menu, where the old plain-getter Array.find() re-ran each
  // time.
  private _localBranches = $derived(this.branches.filter(isLocalBranch));
  private _upstreams = $derived(JSON.stringify(this._localBranches.map(b => [b.name, b.upstream])));
  private _localByName = $derived(new Map(this._localBranches.map(b => [b.name, b])));
  private _remoteBranches = $derived(this.branches.filter(isRemoteBranch));
  private _currentBranch = $derived(findCurrentBranch(this.branches));
  private _defaultBranches = $derived(new Set(this.branches.filter(b => b.isDefault).map(b => `${isRemoteBranch(b) ? 'remote-branch' : 'branch'}:${b.name}`)));
  private _tagRemotes = $derived.by(() => {
    const remotes = new Map<string, string[]>();
    for (const { remote, tags } of this.remoteTags) {
      for (const tag of tags) {
        const known = remotes.get(tag);
        if (known) known.push(remote);
        else remotes.set(tag, [remote]);
      }
    }
    return remotes;
  });
  private _worktreeBranches = $derived(new Map(this.worktrees
    .filter(w => w.branch !== '' && w.branch !== this._currentBranch?.name).map(w => [w.branch, w])));

  /** What the local branches track, to tell whether that changed. */
  get upstreams(): string {
    return this._upstreams;
  }

  get localBranches(): LocalBranch[] {
    return this._localBranches;
  }

  localBranch(name: string): LocalBranch | undefined {
    return this._localByName.get(name);
  }

  get localByName(): ReadonlyMap<string, LocalBranch> {
    return this._localByName;
  }

  get remoteBranches(): RemoteBranch[] {
    return this._remoteBranches;
  }

  get currentBranch(): LocalBranch | undefined {
    return this._currentBranch;
  }

  /** The default branches, as refKey (ref-badge.ts) names them. */
  get defaultBranches(): ReadonlySet<string> {
    return this._defaultBranches;
  }

  /** The worktree other than this one that has the branch checked out. */
  otherWorktreeOf(branch: string): WorktreeInfo | undefined {
    return otherWorktreeOf(branch, this.worktrees, this._currentBranch?.name);
  }

  /** otherWorktreeOf() of every branch that has one. */
  get worktreeBranches(): ReadonlyMap<string, WorktreeInfo> {
    return this._worktreeBranches;
  }

  /** The remotes each tag is on, by the tag's name. */
  get tagRemotes(): ReadonlyMap<string, readonly string[]> {
    return this._tagRemotes;
  }

  /** The remote preselected when nothing points to another: the one
   *  `checkout.defaultRemote` names, else `origin`, else the first one, or
   *  null when the repo has none. */
  get defaultRemote(): string | null {
    return mainRemote(this.remotes.map(r => r.name), this.preferredRemote);
  }

  /** The remote the current branch tracks, as a plain `git fetch` takes it,
   *  else the default one. */
  get currentRemote(): string | null {
    return this.trackedRemote(this._currentBranch);
  }

  /** The remote preselected for a push: the one config makes git push the
   *  current branch to, else its own. */
  get currentPushRemote(): string | null {
    const pushRemote = this._currentBranch?.pushRemote;
    return pushRemote && this.remotes.some(r => r.name === pushRemote) ? pushRemote : this.currentRemote;
  }

  /** The same as currentRemote for any local branch. */
  remoteOf(branch: string): string | null {
    return this.trackedRemote(this.localBranch(branch));
  }

  private trackedRemote(branch: LocalBranch | undefined | null): string | null {
    const names = this.remotes.map(r => r.name);
    const remote = trackedOnRemote(branch, names)?.remote;
    return remote && names.includes(remote) ? remote : this.defaultRemote;
  }

  /** The current branch's name for modal text, or a generic label on a detached HEAD. */
  get currentBranchLabel(): string {
    return this._currentBranch?.name ?? t('common.currentBranch');
  }

  setData(data: ShownRefs) {
    this.outdated = false;
    this.head = data.head;
    this.branches = data.branches;
    this.tags = data.tags;
    this.remotes = data.remotes;
    this.preferredRemote = data.preferredRemote ?? null;
    this.stashes = data.stashes;
    this.worktrees = data.worktrees;
  }

  /** Another local branch was checked out; nothing else changed. */
  moveHead(branches: BranchInfo[], head: HeadInfo) {
    const from = this._currentBranch?.name;
    const to = findCurrentBranch(branches)?.name;
    if (from && to) this.worktrees = this.worktrees.map(w => (w.branch === from ? { ...w, branch: to } : w));
    this.branches = branches;
    this.head = head;
  }

  /** Back to a new store's state, for test isolation only. */
  reset(): void {
    resetToFresh(this, new BranchStore());
  }
}

export const branchStore = new BranchStore();
