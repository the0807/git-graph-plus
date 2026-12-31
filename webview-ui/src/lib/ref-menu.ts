import { headRef, remoteBranchRef, tagRef } from '../../../src/git/ref-names';
import { isOver } from '../../../src/pipelines/request-state';
import { requestOf } from './branch-request';
import { remoteBranchName, worktreeIcon } from './ref-badge';
import type { MenuAction } from '../components/common/ContextMenu.svelte';
import type { Commit, Ref, RemoteBranchRef } from './types';
import { MENU_SEPARATOR, joinMenuGroups } from './menu';
import { t } from './i18n/index.svelte';
import { branchStore } from './stores/branches.svelte';
import { pinItems } from './pinned-branches';
import { openPullFlow } from './pull-flow';
import { openPushFlow } from './push-flow';
import { remoteBranchLabel } from './remote-address';
import { modalStore } from './stores/modals.svelte';
import { getVsCodeApi } from './vscode-api';

/** What the ref submenus need from the graph around them. */
export interface RefMenuContext {
  headDetached: boolean;
  /** The checked-out branch's name. */
  currentBranch: string;
  /** Whether the right-clicked commit is already in the current branch. */
  isOnCurrentBranch: boolean;
  /** Check out a local branch (the graph runs its worktree/behind/dirty checks). */
  checkout(branch: string): void;
  /** Check out a remote branch, e.g. `origin/feat` with local name `feat`. */
  checkoutRemote(fullName: string, branch: string): void;
  /** Check out a tag (detached HEAD), asking about local changes first. */
  checkoutTag(tag: string): void;
}

const noop = () => {};

function copyItem(label: string, text: string): MenuAction {
  return { label, action: () => getVsCodeApi().postMessage({ type: 'copyToClipboard', payload: { text } }) };
}

/** Opens a branch's pull request, or the host's page that creates one, under
 *  the name the host gives it. Of one that is over, both. */
function pullRequestItems(ref: Ref, commit: Commit): MenuAction[] {
  // The host finds out where a local branch was pushed to.
  const remote = ref.type === 'remote-branch' ? ref.remote : undefined;
  const on = remote ?? branchStore.remoteOf(ref.name);
  const mergeRequests = branchStore.remotes.find(r => r.name === on)?.mergeRequests;
  const request = requestOf(ref, commit.hash);
  return [
    ...(request ? [{
      label: t(mergeRequests ? 'graph.openMergeRequest' : 'graph.openPullRequest', { number: request.number }),
      action: () => getVsCodeApi().postMessage({ type: 'openExternalUrl', payload: { url: request.url } }),
    }] : []),
    ...(request && !isOver(request.state) ? [] : [{
      label: mergeRequests ? t('graph.createMergeRequest') : t('graph.createPullRequest'),
      action: () => getVsCodeApi().postMessage({ type: 'createPullRequest', payload: { branch: ref.name, remote } }),
    }]),
  ];
}

/** `source`: a full ref, as a branch and a tag can share a name. */
function mergeIntoItem(source: string, ctx: RefMenuContext): MenuAction {
  return {
    label: t('graph.mergeInto', { branch: ctx.currentBranch }),
    action: () => { modalStore.openMerge(source, branchStore.currentBranchLabel); },
  };
}

/** The current branch onto `onto`, a full ref. */
function rebaseOntoItem(onto: string, ctx: RefMenuContext): MenuAction {
  return {
    label: t('graph.rebaseTo', { branch: ctx.currentBranch }),
    action: () => { modalStore.openRebase(onto); },
  };
}

// Every submenu has its groups in one order, which the sidebar's menus
// (package.json) follow too: look at it, bring it in, its remote, manage it,
// copy, delete.

/** A local branch's submenu. A branch checked out in another worktree offers
 *  to open, pull or remove the worktree instead of creating one or setting its
 *  upstream. The main worktree can't be removed, so neither can its branch. */
function branchMenu(ref: Ref, commit: Commit, ctx: RefMenuContext): MenuAction {
  const branch = ref.name;
  const isCurrentRef = ref.type === 'head';
  const worktree = branchStore.otherWorktreeOf(branch);
  const mergeable = branch !== ctx.currentBranch && !ctx.isOnCurrentBranch;
  const vscode = getVsCodeApi();
  return {
    label: branch,
    icon: worktree ? worktreeIcon(worktree) : 'git-branch',
    action: noop,
    // Empty groups (no delete on the checked-out branch) are skipped.
    children: joinMenuGroups([worktree ? [{
      label: t('graph.openWorktree'),
      action: () => vscode.postMessage({ type: 'openWorktreeInNewWindow', payload: { path: worktree.path } }),
    }] : [], [
      // Checking out or deleting the checked-out branch is a no-op / refused.
      ...(isCurrentRef ? [] : [{ label: t('sidebar.checkout'), action: () => ctx.checkout(branch) }]),
      ...(mergeable ? [mergeIntoItem(headRef(branch), ctx), rebaseOntoItem(headRef(branch), ctx)] : []),
    ], [
      ...(branchStore.remotes.length > 0 ? [
        ...(worktree ? [{ label: t('pull.pull'), action: () => openPullFlow(branch) }] : []),
        { label: t('push.push'), action: () => openPushFlow(branch) },
        ...pullRequestItems(ref, commit),
      ] : []),
      ...(worktree ? [] : [{
        label: t('graph.setUpstream'),
        action: () => {
          const info = branchStore.branches.find(b => !b.remote && b.name === branch);
          modalStore.openSetUpstream(branch, info?.upstreamIsLocal ? undefined : info?.upstream);
        },
      }]),
    ], [
      ...(worktree ? [] : [{
        label: t('graph.createWorktree'),
        action: () => vscode.postMessage({ type: 'worktreeAddModalRequest', payload: { startPoint: branch } }),
      }]),
      { label: t('graph.rename'), action: () => { modalStore.openRenameBranch(branch); } },
      ...pinItems(headRef(branch)),
    ], [
      copyItem(t('graph.copyBranchName'), branch),
    ], [
      ...(worktree && !worktree.isMain ? [{
        label: t('graph.removeWorktree'),
        action: () => { modalStore.openRemoveWorktree(worktree.path, branch); },
        danger: true,
      }] : []),
      ...(isCurrentRef || worktree?.isMain ? [] : [{
        label: t('graph.deleteBranch'),
        action: () => { modalStore.openDeleteBranch(branch); },
        danger: true,
      }]),
    ]]),
  };
}

function remoteBranchMenu(ref: RemoteBranchRef, commit: Commit, ctx: RefMenuContext): MenuAction {
  const fullName = remoteBranchName(ref);
  return {
    label: remoteBranchLabel(fullName),
    icon: 'cloud',
    action: noop,
    children: joinMenuGroups([[
      { label: t('sidebar.checkout'), action: () => ctx.checkoutRemote(fullName, ref.name) },
      ...(ctx.isOnCurrentBranch ? [] : [
        mergeIntoItem(remoteBranchRef(ref.remote, ref.name), ctx),
        rebaseOntoItem(remoteBranchRef(ref.remote, ref.name), ctx),
      ]),
    ], pullRequestItems(ref, commit), pinItems(remoteBranchRef(ref.remote, ref.name)), [
      copyItem(t('graph.copyBranchName'), fullName),
    ], [
      {
        label: t('graph.deleteRemoteBranch'),
        action: () => { modalStore.openDeleteRemoteBranch(ref.remote, ref.name); },
        danger: true,
      },
    ]]),
  };
}

function tagMenu(tag: string, ctx: RefMenuContext): MenuAction {
  const pushRemote = branchStore.currentPushRemote;
  return {
    label: tag,
    icon: 'tag',
    action: noop,
    children: joinMenuGroups([[
      {
        label: t('graph.tagDetails'),
        action: () => getVsCodeApi().postMessage({ type: 'showTagDetails', payload: { name: tag } }),
      },
    ], [
      { label: t('sidebar.checkout'), action: () => ctx.checkoutTag(tag) },
      ...(ctx.isOnCurrentBranch ? [] : [mergeIntoItem(tagRef(tag), ctx)]),
    ], [
      // Only with a remote to push to (as Delete Remote Tag below).
      ...(pushRemote ? [{
        label: t('graph.pushTag', { remote: pushRemote }),
        action: () => modalStore.openPushTag(tag, pushRemote),
      }] : []),
    ], [
      copyItem(t('graph.copyTagName'), tag),
    ], [
      { label: t('graph.deleteTag'), action: () => { modalStore.openDeleteTag(tag); }, danger: true },
      // Remote only, keeping the local tag (the sidebar offers the same).
      ...(branchStore.remotes.length > 0 ? [{
        label: t('graph.deleteRemoteTag'),
        action: () => { modalStore.openDeleteRemoteTag(tag); },
        danger: true,
      }] : []),
    ]]),
  };
}

/** The stash's submenu, or null for a name that isn't `stash@{N}`: guessing
 *  an index there could act on another stash. */
function stashMenu(commit: Commit, name: string): MenuAction | null {
  const match = name.match(/\{(\d+)\}/);
  if (!match) return null;
  const index = parseInt(match[1], 10);
  const entry = branchStore.stashes.find(s => s.index === index);
  // What each of its modals names the stash by.
  const stash = { hash: commit.hash, index, message: entry?.message || name };
  const vscode = getVsCodeApi();
  return {
    label: name,
    icon: 'archive',
    action: noop,
    children: [
      {
        label: t('graph.openStashInMultiDiff'),
        action: () => vscode.postMessage({ type: 'openStashInMultiDiff', payload: { index, hash: commit.hash, message: entry?.message } }),
      },
      MENU_SEPARATOR,
      { label: t('graph.stashApply'), action: () => modalStore.openStashApply(stash, false) },
      { label: t('graph.stashPop'), action: () => modalStore.openStashApply(stash, true) },
      { label: t('stashBranch.menu'), action: () => modalStore.openStashBranch(stash) },
      MENU_SEPARATOR,
      {
        label: t('graph.stashDrop'),
        // Confirmed in a modal, as from the sidebar: a dropped stash is gone.
        action: () => modalStore.openStashDrop(stash),
        danger: true,
      },
    ],
  };
}

/** One submenu per ref on the right-clicked commit (in the order given). */
export function buildRefMenuItems(commit: Commit, refs: readonly Ref[], ctx: RefMenuContext): MenuAction[] {
  const items: MenuAction[] = [];
  for (const ref of refs) {
    if (ref.type === 'head' || ref.type === 'branch') {
      // A detached HEAD is not a branch: no branch submenu for it.
      if (ref.type === 'head' && ctx.headDetached) continue;
      items.push(branchMenu(ref, commit, ctx));
    } else if (ref.type === 'remote-branch') {
      items.push(remoteBranchMenu(ref, commit, ctx));
    } else if (ref.type === 'tag') {
      items.push(tagMenu(ref.name, ctx));
    } else if (ref.type === 'stash') {
      const menu = stashMenu(commit, ref.name);
      if (menu) items.push(menu);
    }
  }
  return items;
}
