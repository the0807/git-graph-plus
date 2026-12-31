/**
 * Centralized modal state store.
 * Any component can call modalStore.openXxx() to show a modal.
 * Only ModalHost.svelte (mounted once by App.svelte) renders them.
 */

import type { TagClash } from '../../../../src/git/types';
import { getVsCodeApi, type WebviewMessage } from '../vscode-api';
import type { OperationType, ResetMode } from '../types';
import { dragMessage, type DragAction } from '../utils/dragDrop';
import type { DirtyPayload } from '../utils/dirty-payload';
import type { Commit } from '../types';
import type { CommitMenuModal } from '../commit-menu';
import type { JobAction, PipelineForge, PipelineJob, PipelineRun, RerunScope } from '../../../../src/pipelines/types';
import type { StashTarget } from '../../../../src/utils/message-bus';

/** A pipeline to run again; see RerunPipelineModal. */
export interface RerunTarget { remote: string; forge: PipelineForge; run: PipelineRun; scopes: RerunScope[]; failed: number; total: number }

/** A job to run again or cancel; see ChangeJobModal. */
export interface JobTarget { remote: string; forge: PipelineForge; run: PipelineRun; job: Pick<PipelineJob, 'id' | 'name'>; action: JobAction }

/** The local branches that track remote branch `remote`, of which one is checked
 *  out. `dirtyPayload`: how to handle local changes, where already asked. */
export interface TrackingChoice { remote: string; branches: string[]; dirtyPayload: DirtyPayload }

/** A branch that another worktree has checked out, and that worktree. */
export interface BranchInWorktree { ref: string; path: string; displayPath: string; isMain: boolean }
export interface PushUpToCommit { hash: string; abbreviatedHash: string; subject: string }

const NO_STASH: StashTarget = { hash: '', index: 0, message: '' };

class ModalStore {
  // ── Delete Branch ──
  deleteBranch = $state({ show: false, name: '' });
  openDeleteBranch(name: string) { this.deleteBranch = { show: true, name }; }
  closeDeleteBranch() { this.deleteBranch = { show: false, name: '' }; }

  // ── Clean Up Branches ──
  cleanUpBranches = $state({ show: false });
  openCleanUpBranches() { this.cleanUpBranches = { show: true }; }
  closeCleanUpBranches() { this.cleanUpBranches = { show: false }; }

  // ── Undo Last Action ──
  undo = $state({ show: false });
  openUndo() { this.undo = { show: true }; }
  closeUndo() { this.undo = { show: false }; }

  // ── Delete Tag ──
  deleteTag = $state({ show: false, name: '' });
  openDeleteTag(name: string) { this.deleteTag = { show: true, name }; }
  closeDeleteTag() { this.deleteTag = { show: false, name: '' }; }

  // ── Create Branch ──
  createBranch = $state({ show: false, startPoint: '' });
  openCreateBranch(startPoint: string) { this.createBranch = { show: true, startPoint }; }
  closeCreateBranch() { this.createBranch = { show: false, startPoint: '' }; }

  // ── Create Tag ──
  createTag = $state({ show: false, ref: '' });
  openCreateTag(ref: string) { this.createTag = { show: true, ref }; }
  closeCreateTag() { this.createTag = { show: false, ref: '' }; }

  // ── Merge Branch ──
  merge = $state({ show: false, source: '', target: '' });
  openMerge(source: string, target: string) { this.merge = { show: true, source, target }; }
  closeMerge() { this.merge = { show: false, source: '', target: '' }; }

  // ── Checkout Remote ──
  checkoutRemote = $state<{ show: boolean; remoteName: string; localName: string; dirty: boolean; dirtyPayload: DirtyPayload }>({ show: false, remoteName: '', localName: '', dirty: false, dirtyPayload: {} });
  openCheckoutRemote(remoteName: string, localName: string, dirty = false, dirtyPayload: DirtyPayload = {}) { this.checkoutRemote = { show: true, remoteName, localName, dirty, dirtyPayload }; }
  closeCheckoutRemote() { this.checkoutRemote = { show: false, remoteName: '', localName: '', dirty: false, dirtyPayload: {} }; }

  // ── Rename Branch ──
  renameBranch = $state({ show: false, oldName: '' });
  openRenameBranch(oldName: string) { this.renameBranch = { show: true, oldName }; }
  closeRenameBranch() { this.renameBranch = { show: false, oldName: '' }; }

  // ── Delete Remote Branch ──
  deleteRemoteBranch = $state({ show: false, remote: '', name: '' });
  openDeleteRemoteBranch(remote: string, name: string) { this.deleteRemoteBranch = { show: true, remote, name }; }
  closeDeleteRemoteBranch() { this.deleteRemoteBranch = { show: false, remote: '', name: '' }; }

  // ── Remove Worktree ──
  removeWorktree = $state({ show: false, path: '', branch: '' });
  openRemoveWorktree(path: string, branch: string) { this.removeWorktree = { show: true, path, branch }; }
  closeRemoveWorktree() { this.removeWorktree = { show: false, path: '', branch: '' }; }

  // ── Stash Drop ──
  stashDrop = $state({ show: false, ...NO_STASH });
  openStashDrop(stash: StashTarget) { this.stashDrop = { show: true, ...stash }; }
  closeStashDrop() { this.stashDrop = { show: false, ...NO_STASH }; }

  stashBranch = $state({ show: false, ...NO_STASH });
  openStashBranch(stash: StashTarget) { this.stashBranch = { show: true, ...stash }; }
  closeStashBranch() { this.stashBranch = { show: false, ...NO_STASH }; }

  // ── Delete Remote Tag ──
  deleteRemoteTag = $state({ show: false, tagName: '' });
  openDeleteRemoteTag(tagName: string) { this.deleteRemoteTag = { show: true, tagName }; }
  closeDeleteRemoteTag() { this.deleteRemoteTag = { show: false, tagName: '' }; }

  // ── Add Worktree ──
  addWorktree = $state<{ show: boolean; defaultPath: string; startPoint?: string }>({ show: false, defaultPath: '' });
  openAddWorktree(defaultPath: string, startPoint?: string) { this.addWorktree = { show: true, defaultPath, startPoint }; }
  closeAddWorktree() { this.addWorktree = { show: false, defaultPath: '' }; }

  // ── Tag Details ──
  tagDetails = $state<{ show: boolean; name: string; message?: string }>({ show: false, name: '' });
  openTagDetails(name: string, message?: string) { this.tagDetails = { show: true, name, message }; }
  closeTagDetails() { this.tagDetails = { show: false, name: '' }; }

  // ── Stash Apply/Pop ──
  stashApply = $state({ show: false, ...NO_STASH, drop: false });
  openStashApply(stash: StashTarget, drop: boolean) { this.stashApply = { show: true, ...stash, drop }; }
  closeStashApply() { this.stashApply = { show: false, ...NO_STASH, drop: false }; }

  // ── Manage Remotes ──
  manageRemotes = $state({ show: false });
  openManageRemotes() { this.manageRemotes = { show: true }; }
  closeManageRemotes() { this.manageRemotes = { show: false }; }

  // ── User Details (git user.name / user.email) ──
  userDetails = $state({ show: false });
  openUserDetails() { this.userDetails = { show: true }; }
  closeUserDetails() { this.userDetails = { show: false }; }

  // ── Stash Save ──
  stashSave = $state({ show: false });
  openStashSave() { this.stashSave = { show: true }; }
  closeStashSave() { this.stashSave = { show: false }; }

  // ── Stash Restore (partial) ──
  stashRestore = $state<StashTarget & { show: boolean; paths: string[] }>({ show: false, ...NO_STASH, paths: [] });
  openStashRestore(stash: StashTarget, paths: string[]) { this.stashRestore = { show: true, ...stash, paths }; }
  closeStashRestore() { this.stashRestore = { show: false, ...NO_STASH, paths: [] }; }

  // ── Amend (last commit) ──
  amend = $state<{ show: boolean; hash: string; message: string; isPushed: boolean }>({ show: false, hash: '', message: '', isPushed: false });
  openAmend(p: { hash: string; message: string; isPushed: boolean }) { this.amend = { show: true, ...p }; }
  closeAmend() { this.amend = { show: false, hash: '', message: '', isPushed: false }; }

  // ── Set Upstream ──
  setUpstream = $state({ show: false, branchName: '', currentUpstream: '' });
  openSetUpstream(branchName: string, currentUpstream?: string) { this.setUpstream = { show: true, branchName, currentUpstream: currentUpstream ?? '' }; }
  closeSetUpstream() { this.setUpstream = { show: false, branchName: '', currentUpstream: '' }; }

  // ── Fetch ──
  /** `clashes`: the tags that differ from the remote's, once known. */
  fetch = $state<{ show: boolean; remote: string; clashes?: TagClash[] }>({ show: false, remote: '' });
  openFetch(remote: string, clashes?: TagClash[]) { this.fetch = { show: true, remote, clashes }; }
  closeFetch() { this.fetch = { show: false, remote: '' }; }

  // ── Pull ──
  /** `worktreeBranch`: the branch of another worktree; empty for the current one. */
  pull = $state({ show: false, worktreeBranch: '' });
  openPull(worktreeBranch = '') { this.pull = { show: true, worktreeBranch }; }
  closePull() { this.pull = { show: false, worktreeBranch: '' }; }

  // ── Push ──
  /** `commit` set: "Push up to here", push the branch only up to it.
   *  `branch`: the branch to push, '' for the current one. */
  push = $state({ show: false, remote: '', commit: null as PushUpToCommit | null, branch: '' });
  openPush(remote: string, commit: PushUpToCommit | null = null, branch = '') { this.push = { show: true, remote, commit, branch }; }
  closePush() { this.push = { show: false, remote: '', commit: null, branch: '' }; }

  // ── Flow Init ──
  flowInit = $state({ show: false });
  openFlowInit() { this.flowInit = { show: true }; }
  closeFlowInit() { this.flowInit = { show: false }; }

  // ── Flow Start ──
  flowStart = $state<{ show: boolean; flowType: string }>({ show: false, flowType: 'feature' });
  openFlowStart(flowType: string) { this.flowStart = { show: true, flowType }; }
  closeFlowStart() { this.flowStart = { show: false, flowType: 'feature' }; }

  // ── Flow Finish ──
  flowFinish = $state<{ show: boolean; flowType: string; branchName: string }>({ show: false, flowType: 'feature', branchName: '' });
  openFlowFinish(flowType: string, branchName: string) { this.flowFinish = { show: true, flowType, branchName }; }
  closeFlowFinish() { this.flowFinish = { show: false, flowType: 'feature', branchName: '' }; }

  // ── Push Tag ──
  /** `tagName` null pushes every tag. */
  pushTag = $state<{ show: boolean; tagName: string | null; remote: string }>({ show: false, tagName: null, remote: '' });
  openPushTag(tagName: string | null, remote: string) { this.pushTag = { show: true, tagName, remote }; }
  closePushTag() { this.pushTag = { show: false, tagName: null, remote: '' }; }

  // ── Graph (commit row) modals ──
  // `base: null` = from the root commit (#129).
  interactiveRebase = $state<{ show: boolean; base: string | null }>({ show: false, base: null });
  openInteractiveRebase(base: string | null) { this.interactiveRebase = { show: true, base }; }
  closeInteractiveRebase() { this.interactiveRebase = { show: false, base: null }; }

  // "Interactive Rebase selected commits" on another branch: pick the branch
  // to check out first. `base` is held across the checkout (rebaseAfterCheckout).
  rebaseTarget = $state<{ show: boolean; branches: string[] }>({ show: false, branches: [] });
  openRebaseTarget(branches: string[], base: string) {
    this.rebaseTarget = { show: true, branches };
    this.rebaseAfterCheckout = base;
  }
  closeRebaseTarget() { this.rebaseTarget = { show: false, branches: [] }; }
  /** Base of the interactive rebase to open once the confirmed checkout
   *  completes; null when none is pending. Not a modal itself. */
  rebaseAfterCheckout = $state<string | null>(null);

  /** `defaultMode` unset = the configured default (the reflog offers hard). */
  reset = $state<{ show: boolean; hash: string; defaultMode?: ResetMode }>({ show: false, hash: '' });
  openReset(hash: string, defaultMode?: ResetMode) { this.reset = { show: true, hash, defaultMode }; }
  closeReset() { this.reset = { show: false, hash: '' }; }

  rebase = $state({ show: false, onto: '' });
  openRebase(onto: string) { this.rebase = { show: true, onto }; }
  closeRebase() { this.rebase = { show: false, onto: '' }; }

  /** Commits to cherry-pick, oldest→newest: one from the commit menu, or the multi-selection. */
  cherryPick = $state<{ show: boolean; commits: string[] }>({ show: false, commits: [] });
  openCherryPick(commits: string[]) { this.cherryPick = { show: true, commits }; }
  closeCherryPick() { this.cherryPick = { show: false, commits: [] }; }

  revert = $state({ show: false, hash: '' });
  openRevert(hash: string) { this.revert = { show: true, hash }; }
  closeRevert() { this.revert = { show: false, hash: '' }; }

  /** The shared fixup/squash/amend! modal; `message` prefills the amend! textarea. */
  autosquash = $state<{ show: boolean; hash: string; subject: string; message: string; mode: 'fixup' | 'squash' | 'amend' }>({ show: false, hash: '', subject: '', message: '', mode: 'fixup' });
  openAutosquash(p: { hash: string; subject: string; message: string; mode: 'fixup' | 'squash' | 'amend' }) { this.autosquash = { show: true, ...p }; }
  closeAutosquash() { this.autosquash = { show: false, hash: '', subject: '', message: '', mode: 'fixup' }; }

  /** Squash selected commits: the validated chain (oldest→newest). */
  squash = $state<{ show: boolean; chain: Commit[]; hasPushedCommits: boolean }>({ show: false, chain: [], hasPushedCommits: false });
  openSquash(chain: Commit[], hasPushedCommits: boolean) { this.squash = { show: true, chain, hasPushedCommits }; }
  closeSquash() { this.squash = { show: false, chain: [], hasPushedCommits: false }; }

  /** `detached`: check out the commit itself (detached HEAD), so the branches
   *  at it are not offered. `preferred`: the branch the user asked to check
   *  out, preselected. */
  checkoutCommit = $state<{ show: boolean; hash: string; detached: boolean; preferred: string; tracking?: TrackingChoice }>({ show: false, hash: '', detached: false, preferred: '' });
  openCheckoutCommit(hash: string, detached = false, preferred = '') { this.checkoutCommit = { show: true, hash, detached, preferred }; }
  /** The same modal, to pick one of the local branches that track a remote branch. */
  openCheckoutTracking(tracking: TrackingChoice, preferred: string) { this.checkoutCommit = { show: true, hash: '', detached: false, preferred, tracking }; }
  closeCheckoutCommit() { this.checkoutCommit = { show: false, hash: '', detached: false, preferred: '' }; }

  /** `dirtyPayload`: how the checkout that led here handles local changes.
   *  `checkout`: opened on the way to checking the branch out, so the modal
   *  starts with checkout on; otherwise it updates the branch in place. */
  fastForward = $state<{ show: boolean; localBranch: string; remote: string; dirtyPayload: DirtyPayload; checkout: boolean }>({ show: false, localBranch: '', remote: '', dirtyPayload: {}, checkout: false });
  openFastForward(localBranch: string, remote: string, dirtyPayload: DirtyPayload = {}, checkout = false) { this.fastForward = { show: true, localBranch, remote, dirtyPayload, checkout }; }
  closeFastForward() { this.fastForward = { show: false, localBranch: '', remote: '', dirtyPayload: {}, checkout: false }; }

  worktreeBlocked = $state<{ show: boolean; branches: BranchInWorktree[] }>({ show: false, branches: [] });
  openWorktreeBlocked(branches: BranchInWorktree[]) { this.worktreeBlocked = { show: true, branches }; }
  closeWorktreeBlocked() { this.worktreeBlocked = { show: false, branches: [] }; }

  // ── Abort a paused merge/rebase/cherry-pick/revert ──
  abortConfirm = $state<{ show: false } | { show: true; operation: OperationType }>({ show: false });
  openAbortConfirm(operation: OperationType) { this.abortConfirm = { show: true, operation }; }
  closeAbortConfirm() { this.abortConfirm = { show: false }; }

  // ── Add Remote / no remote to push or fetch ──
  addRemote = $state({ show: false });
  openAddRemote() { this.addRemote = { show: true }; }
  closeAddRemote() { this.addRemote = { show: false }; }

  noRemotesError = $state({ show: false });
  openNoRemotesError() { this.noRemotesError = { show: true }; }
  closeNoRemotesError() { this.noRemotesError = { show: false }; }

  // ── CI pipelines ──
  rerunPipeline = $state.raw<{ show: false } | { show: true; target: RerunTarget }>({ show: false });
  openRerunPipeline(target: RerunTarget) { this.rerunPipeline = { show: true, target }; }
  closeRerunPipeline() { this.rerunPipeline = { show: false }; }

  cancelPipeline = $state.raw<{ show: false } | { show: true; target: { remote: string; run: PipelineRun } }>({ show: false });
  openCancelPipeline(remote: string, run: PipelineRun) { this.cancelPipeline = { show: true, target: { remote, run } }; }
  closeCancelPipeline() { this.cancelPipeline = { show: false }; }

  changeJob = $state.raw<{ show: false } | { show: true; target: JobTarget }>({ show: false });
  openChangeJob(target: JobTarget) { this.changeJob = { show: true, target }; }
  closeChangeJob() { this.changeJob = { show: false }; }

  /** Open the modal a commit context-menu entry asked for. */
  openCommitMenuModal(modal: CommitMenuModal) {
    switch (modal.kind) {
      case 'rebase': this.openRebase(modal.onto); break;
      case 'reset': this.openReset(modal.hash); break;
      case 'cherryPick': this.openCherryPick(modal.commits); break;
      case 'revert': this.openRevert(modal.hash); break;
      case 'autosquash': this.openAutosquash({ hash: modal.hash, subject: modal.subject, message: modal.message, mode: modal.mode }); break;
    }
  }

  // ── Drag rebase/merge (shared by graph drop and toolbar Lean Branching) ──
  // Clean tree → post the op immediately. Dirty tree → stash the pending op so
  // ModalHost.svelte renders DirtyActionModal; on confirm it posts with the chosen
  // dirty payload. Mirrors the original CommitGraph runDrag/dragDirty flow.
  dragAction = $state<DragAction | null>(null);
  runDrag(action: DragAction, dirty: boolean) {
    if (dirty) {
      this.dragAction = action;
      return;
    }
    getVsCodeApi().postMessage(dragMessage(action));
  }
  closeDragAction() { this.dragAction = null; }

  // Single source of truth for "which fields are modals". anyOpen derives from
  // this instead of a hand-maintained OR-chain that historically forgot newly
  // added modals (e.g. amend). Svelte compiles class $state fields to prototype
  // getters, so they aren't enumerable on the instance and must be listed by
  // name; reading this[key].show through the getter keeps anyOpen reactive.
  private static readonly MODAL_KEYS = [
    'deleteBranch', 'cleanUpBranches', 'undo', 'deleteTag', 'createBranch', 'createTag', 'merge', 'checkoutRemote',
    'renameBranch', 'deleteRemoteBranch', 'removeWorktree', 'stashApply',
    'stashSave', 'stashRestore', 'amend', 'setUpstream', 'fetch', 'pull', 'push',
    'flowInit', 'flowStart', 'flowFinish', 'pushTag', 'manageRemotes',
    'userDetails', 'stashDrop', 'stashBranch', 'deleteRemoteTag', 'addWorktree', 'tagDetails',
    'interactiveRebase', 'rebaseTarget', 'reset', 'rebase', 'cherryPick', 'revert',
    'autosquash', 'squash', 'checkoutCommit', 'fastForward', 'worktreeBlocked',
    'abortConfirm', 'addRemote', 'noRemotesError', 'rerunPipeline', 'cancelPipeline', 'changeJob',
  ] as const;

  get anyOpen(): boolean {
    return this.dragAction !== null || ModalStore.MODAL_KEYS.some(k => (this[k] as { show: boolean }).show);
  }

  /** Close the modal whose request failed, for the one modal that stays open
   *  while its request runs (user details: save and remove). Every other modal
   *  closes before it posts, so an error for its request must leave alone the
   *  same modal opened again meanwhile (a second Fetch while the first still
   *  runs), and any other modal the user is filling in. */
  closeForSource(source: WebviewMessage['type'] | undefined): void {
    if (source === 'setUserDetails' || source === 'removeUserDetails') this.closeUserDetails();
  }

  /** Close every open modal: each of MODAL_KEYS through its own close
   *  method (a key without one doesn't compile), the drag choice, and a
   *  rebase waiting on a checkout. */
  closeAll() {
    for (const key of ModalStore.MODAL_KEYS) {
      const close = `close${key.charAt(0).toUpperCase()}${key.slice(1)}` as `close${Capitalize<ModalKey>}`;
      this[close]();
    }
    this.closeDragAction();
    this.rebaseAfterCheckout = null;
  }
}

export const modalStore = new ModalStore();

export type ModalKey = typeof ModalStore['MODAL_KEYS'][number];
