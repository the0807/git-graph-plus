/**
 * Centralized modal state store.
 * Any component can call modalStore.openXxx() to show a modal.
 * Only ModalHost.svelte (mounted once by App.svelte) renders them.
 */

import { getVsCodeApi } from '../vscode-api';
import type { FlowType } from '../types';
import { dragRebaseMessage, dragMergeMessage } from '../utils/dragDrop';
import type { DirtyPayload } from '../utils/dirty-payload';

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

  // ── Stash Rename ──
  stashRename = $state({ show: false, index: 0, message: '' });
  openStashRename(index: number, message: string) { this.stashRename = { show: true, index, message }; }
  closeStashRename() { this.stashRename = { show: false, index: 0, message: '' }; }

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
  push = $state({ show: false, forceMode: 'none' as 'none' | 'with-lease' | 'force', setUpstream: true, remote: 'origin', allTags: false, commit: null as PushUpToCommit | null });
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
  pushTag = $state({ show: false, tagName: '', remote: 'origin' });
  openPushTag(tagName: string, remote = 'origin') { this.pushTag = { show: true, tagName, remote }; }
  closePushTag() { this.pushTag = { show: false, tagName: '', remote: 'origin' }; }

  // ── Graph modals ──
  // CommitGraph renders its own modals (reset, revert, cherry-pick, interactive
  // rebase, ...; their props live there). This flag only tracks whether one is
  // open, so anyOpen (and the graph's ↑/↓ nav guard) sees it.
  graphModal = $state({ show: false });
  setGraphModalOpen(open: boolean) {
    if (this.graphModal.show !== open) this.graphModal = { show: open };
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
    'renameBranch', 'deleteRemoteBranch', 'removeWorktree', 'stashApply', 'stashRename',
    'stashSave', 'stashRestore', 'amend', 'setUpstream', 'fetch', 'pull', 'push',
    'flowInit', 'flowStart', 'flowFinish', 'pushTag', 'graphModal', 'manageRemotes',
    'userDetails', 'stashDrop', 'deleteRemoteTag', 'addWorktree', 'tagDetails',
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
      stashRename: () => this.closeStashRename(),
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

  /** Close every open modal. Called when the extension reports an error so the
   *  user is not left staring at a stale modal whose operation has already failed. */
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
    this.closeStashRename();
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
    this.closeDeleteRemoteTag();
    this.closeAddWorktree();
    this.closeTagDetails();
  }
}

export const modalStore = new ModalStore();
