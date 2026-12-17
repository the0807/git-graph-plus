/**
 * Centralized modal state store.
 * Any component can call modalStore.openXxx() to show a modal.
 * Only ModalHost.svelte (mounted once by App.svelte) renders them.
 */

import { getVsCodeApi } from '../vscode-api';
import type { FlowType, OperationType, ResetMode } from '../types';
import type { PushForceChoice } from '../defaults-shape';
import { dragRebaseMessage, dragMergeMessage } from '../utils/dragDrop';
import type { DirtyPayload } from '../utils/dirty-payload';
import type { Commit } from '../types';
import type { CommitMenuModal } from '../commit-menu';

export interface PushUpToCommit { hash: string; abbreviatedHash: string; subject: string }

class ModalStore {
  // ── Delete Branch ──
  deleteBranch = $state({ show: false, name: '' });
  openDeleteBranch(name: string) { this.deleteBranch = { show: true, name }; }
  closeDeleteBranch() { this.deleteBranch = { show: false, name: '' }; }

  // ── Delete Tag ──
  deleteTag = $state({ show: false, name: '' });
  openDeleteTag(name: string) { this.deleteTag = { show: true, name }; }
  closeDeleteTag() { this.deleteTag = { show: false, name: '' }; }

  // ── Create Branch ──
  createBranch = $state({ show: false, startPoint: '', subject: '' });
  openCreateBranch(startPoint: string, subject = '') { this.createBranch = { show: true, startPoint, subject }; }
  closeCreateBranch() { this.createBranch = { show: false, startPoint: '', subject: '' }; }

  // ── Create Tag ──
  createTag = $state({ show: false, ref: '', subject: '' });
  openCreateTag(ref: string, subject = '') { this.createTag = { show: true, ref, subject }; }
  closeCreateTag() { this.createTag = { show: false, ref: '', subject: '' }; }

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
  stashDrop = $state({ show: false, index: 0, message: '' });
  openStashDrop(index: number, message: string) { this.stashDrop = { show: true, index, message }; }
  closeStashDrop() { this.stashDrop = { show: false, index: 0, message: '' }; }

  stashBranch = $state({ show: false, index: 0, message: '' });
  openStashBranch(index: number, message: string) { this.stashBranch = { show: true, index, message }; }
  closeStashBranch() { this.stashBranch = { show: false, index: 0, message: '' }; }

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
  stashApply = $state({ show: false, index: 0, message: '', drop: false });
  openStashApply(index: number, message: string, drop: boolean) { this.stashApply = { show: true, index, message, drop }; }
  closeStashApply() { this.stashApply = { show: false, index: 0, message: '', drop: false }; }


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
  stashRestore = $state<{ show: boolean; index: number; message: string; paths: string[] }>({ show: false, index: 0, message: '', paths: [] });
  openStashRestore(index: number, message: string, paths: string[]) { this.stashRestore = { show: true, index, message, paths }; }
  closeStashRestore() { this.stashRestore = { show: false, index: 0, message: '', paths: [] }; }

  // ── Amend (last commit) ──
  amend = $state<{ show: boolean; hash: string; subject: string; message: string; isPushed: boolean }>({ show: false, hash: '', subject: '', message: '', isPushed: false });
  openAmend(p: { hash: string; subject: string; message: string; isPushed: boolean }) { this.amend = { show: true, ...p }; }
  closeAmend() { this.amend = { show: false, hash: '', subject: '', message: '', isPushed: false }; }

  // ── Set Upstream ──
  setUpstream = $state({ show: false, branchName: '', currentUpstream: '' });
  openSetUpstream(branchName: string, currentUpstream?: string) { this.setUpstream = { show: true, branchName, currentUpstream: currentUpstream ?? '' }; }
  closeSetUpstream() { this.setUpstream = { show: false, branchName: '', currentUpstream: '' }; }

  // ── Fetch ──
  fetch = $state({ show: false, allRemotes: false, remote: 'origin' });
  openFetch(remote = 'origin') { this.fetch = { show: true, allRemotes: false, remote }; }
  closeFetch() { this.fetch = { show: false, allRemotes: false, remote: 'origin' }; }

  // ── Pull ──
  pull = $state({ show: false, rebase: true, stash: false });
  openPull() { this.pull = { show: true, rebase: true, stash: false }; }
  closePull() { this.pull = { show: false, rebase: true, stash: false }; }

  // ── Push ──
  /** `commit` set: "Push up to here", push the current branch only up to it. */
  push = $state({ show: false, forceMode: 'none' as PushForceChoice, setUpstream: true, remote: 'origin', allTags: false, commit: null as PushUpToCommit | null });
  openPush(remote = 'origin', commit: PushUpToCommit | null = null) { this.push = { show: true, forceMode: 'none', setUpstream: true, remote, allTags: false, commit }; }
  closePush() { this.push = { show: false, forceMode: 'none', setUpstream: true, remote: 'origin', allTags: false, commit: null }; }

  // ── Flow Init ──
  flowInit = $state({ show: false });
  openFlowInit() { this.flowInit = { show: true }; }
  closeFlowInit() { this.flowInit = { show: false }; }

  // ── Flow Start ──
  flowStart = $state<{ show: boolean; flowType: FlowType }>({ show: false, flowType: 'feature' });
  openFlowStart(flowType: FlowType) { this.flowStart = { show: true, flowType }; }
  closeFlowStart() { this.flowStart = { show: false, flowType: 'feature' }; }

  // ── Flow Finish ──
  flowFinish = $state<{ show: boolean; flowType: FlowType; branchName: string }>({ show: false, flowType: 'feature', branchName: '' });
  openFlowFinish(flowType: FlowType, branchName: string) { this.flowFinish = { show: true, flowType, branchName }; }
  closeFlowFinish() { this.flowFinish = { show: false, flowType: 'feature', branchName: '' }; }

  // ── Push Tag ──
  /** `tagName` null pushes every tag. */
  pushTag = $state<{ show: boolean; tagName: string | null; remote: string }>({ show: false, tagName: null, remote: 'origin' });
  openPushTag(tagName: string | null, remote = 'origin') { this.pushTag = { show: true, tagName, remote }; }
  closePushTag() { this.pushTag = { show: false, tagName: null, remote: 'origin' }; }

  // ── Graph (commit row) modals ──
  // `base: null` = from the root commit (#129).
  interactiveRebase = $state<{ show: boolean; base: string | null }>({ show: false, base: null });
  openInteractiveRebase(base: string | null) { this.interactiveRebase = { show: true, base }; }
  closeInteractiveRebase() { this.interactiveRebase = { show: false, base: null }; }

  // "Interactive Rebase selected commits" on another branch: pick the branch
  // to check out first. `base` is held across the checkout (rebaseAfterCheckout).
  rebaseTarget = $state<{ show: boolean; branches: string[]; base: string }>({ show: false, branches: [], base: '' });
  openRebaseTarget(branches: string[], base: string) {
    this.rebaseTarget = { show: true, branches, base };
    this.rebaseAfterCheckout = base;
  }
  closeRebaseTarget() { this.rebaseTarget = { show: false, branches: [], base: '' }; }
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
   *  at it are not offered. */
  checkoutCommit = $state({ show: false, hash: '', detached: false });
  openCheckoutCommit(hash: string, detached = false) { this.checkoutCommit = { show: true, hash, detached }; }
  closeCheckoutCommit() { this.checkoutCommit = { show: false, hash: '', detached: false }; }

  /** `dirtyPayload`: how the checkout that led here handles local changes. */
  fastForward = $state<{ show: boolean; localBranch: string; remote: string; dirtyPayload: DirtyPayload }>({ show: false, localBranch: '', remote: '', dirtyPayload: {} });
  openFastForward(localBranch: string, remote: string, dirtyPayload: DirtyPayload = {}) { this.fastForward = { show: true, localBranch, remote, dirtyPayload }; }
  closeFastForward() { this.fastForward = { show: false, localBranch: '', remote: '', dirtyPayload: {} }; }

  worktreeBlocked = $state({ show: false, ref: '', path: '', displayPath: '' });
  openWorktreeBlocked(ref: string, path: string, displayPath: string) { this.worktreeBlocked = { show: true, ref, path, displayPath }; }
  closeWorktreeBlocked() { this.worktreeBlocked = { show: false, ref: '', path: '', displayPath: '' }; }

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
  dragAction = $state<{ op: 'rebase' | 'merge'; source: string; target: string } | null>(null);
  runDrag(op: 'rebase' | 'merge', source: string, target: string, dirty: boolean) {
    if (dirty) {
      this.dragAction = { op, source, target };
      return;
    }
    const msg = op === 'rebase' ? dragRebaseMessage(source, target) : dragMergeMessage(source, target);
    getVsCodeApi().postMessage(msg);
  }
  closeDragAction() { this.dragAction = null; }

  // Single source of truth for "which fields are modals". anyOpen derives from
  // this instead of a hand-maintained OR-chain that historically forgot newly
  // added modals (e.g. amend). Svelte compiles class $state fields to prototype
  // getters, so they aren't enumerable on the instance and must be listed by
  // name; reading this[key].show through the getter keeps anyOpen reactive.
  private static readonly MODAL_KEYS = [
    'deleteBranch', 'deleteTag', 'createBranch', 'createTag', 'merge', 'checkoutRemote',
    'renameBranch', 'deleteRemoteBranch', 'removeWorktree', 'stashApply',
    'stashSave', 'stashRestore', 'amend', 'setUpstream', 'fetch', 'pull', 'push',
    'flowInit', 'flowStart', 'flowFinish', 'pushTag', 'manageRemotes',
    'userDetails', 'stashDrop', 'stashBranch', 'deleteRemoteTag', 'addWorktree', 'tagDetails',
    'interactiveRebase', 'rebaseTarget', 'reset', 'rebase', 'cherryPick', 'revert',
    'autosquash', 'squash', 'checkoutCommit', 'fastForward', 'worktreeBlocked',
    'abortConfirm', 'addRemote', 'noRemotesError',
  ] as const;

  get anyOpen(): boolean {
    return this.dragAction !== null || ModalStore.MODAL_KEYS.some(k => (this[k] as { show: boolean }).show);
  }

  /** Map of WebviewMessage type → close fn. When the extension reports an
   *  error tagged with `source`, only the modal that originated the failing
   *  operation is closed — unrelated modals (e.g. CreateBranch being filled
   *  out while a background getStats errors) stay open. */
  closeForSource(source: string | undefined): void {
    if (!source) return;
    const map: Record<string, () => void> = {
      deleteBranch: () => this.closeDeleteBranch(),
      deleteTag: () => this.closeDeleteTag(),
      deleteRemoteTag: () => { this.closeDeleteTag(); this.closeDeleteRemoteTag(); },
      createBranch: () => this.closeCreateBranch(),
      createTag: () => this.closeCreateTag(),
      merge: () => this.closeMerge(),
      checkout: () => this.closeCheckoutRemote(),
      checkoutRemote: () => this.closeCheckoutRemote(),
      renameBranch: () => this.closeRenameBranch(),
      deleteRemoteBranch: () => this.closeDeleteRemoteBranch(),
      worktreeAdd: () => this.closeAddWorktree(),
      worktreeRemove: () => this.closeRemoveWorktree(),
      stashApply: () => this.closeStashApply(),
      stashPop: () => this.closeStashApply(),
      stashDrop: () => { this.closeStashApply(); this.closeStashDrop(); },
      stashSave: () => this.closeStashSave(),
      amendCommit: () => this.closeAmend(),
      setUpstream: () => this.closeSetUpstream(),
      fetch: () => this.closeFetch(),
      pull: () => this.closePull(),
      push: () => this.closePush(),
      flowInit: () => this.closeFlowInit(),
      flowStart: () => this.closeFlowStart(),
      flowFinish: () => this.closeFlowFinish(),
      // The flowStart/flowFinish modals dispatch a single 'flowAction' message
      // (not 'flowStart'/'flowFinish' verbatim). Close both if either errors;
      // only the actually-open one will be affected.
      flowAction: () => { this.closeFlowStart(); this.closeFlowFinish(); },
      pushTag: () => this.closePushTag(),
      pushAllTags: () => this.closePushTag(),
      dragRebase: () => this.closeDragAction(),
      dragMerge: () => this.closeDragAction(),
      setUserDetails: () => this.closeUserDetails(),
      removeUserDetails: () => this.closeUserDetails(),
    };
    map[source]?.();
  }

  /** Close every open modal. */
  closeAll() {
    this.closeDeleteBranch();
    this.closeDeleteTag();
    this.closeCreateBranch();
    this.closeCreateTag();
    this.closeMerge();
    this.closeCheckoutRemote();
    this.closeRenameBranch();
    this.closeDeleteRemoteBranch();
    this.closeRemoveWorktree();
    this.closeStashApply();
    this.closeStashSave();
    this.closeStashRestore();
    this.closeAmend();
    this.closeSetUpstream();
    this.closeFetch();
    this.closePull();
    this.closePush();
    this.closeFlowInit();
    this.closeFlowStart();
    this.closeFlowFinish();
    this.closePushTag();
    this.closeManageRemotes();
    this.closeUserDetails();
    this.closeDragAction();
    this.closeStashDrop();
    this.closeStashBranch();
    this.closeDeleteRemoteTag();
    this.closeAddWorktree();
    this.closeTagDetails();
    this.closeInteractiveRebase();
    this.closeRebaseTarget();
    this.rebaseAfterCheckout = null;
    this.closeReset();
    this.closeRebase();
    this.closeCherryPick();
    this.closeRevert();
    this.closeAutosquash();
    this.closeSquash();
    this.closeCheckoutCommit();
    this.closeFastForward();
    this.closeWorktreeBlocked();
    this.closeAbortConfirm();
    this.closeAddRemote();
    this.closeNoRemotesError();
  }
}

export const modalStore = new ModalStore();
