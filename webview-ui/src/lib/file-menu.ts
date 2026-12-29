import type { MenuAction, MenuItem } from '../components/common/ContextMenu.svelte';
import type { Commit, ExternalDiffTarget } from './types';
import { extensionOf } from '../../../src/git/image-types';
import { t } from './i18n/index.svelte';
import { MENU_SEPARATOR } from './menu';
import { fileHistoryStore } from './stores/file-history.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { getVsCodeApi } from './vscode-api';

/** Reveal and copy-path items that end every file menu. */
function pathMenuItems(path: string, row?: string): MenuAction[] {
  const vscode = getVsCodeApi();
  return [
    { label: t('file.revealInExplorer'), action: () => vscode.postMessage({ type: 'revealInExplorer', payload: { file: path, row } }) },
    { label: t('file.copyPath'), action: () => vscode.postMessage({ type: 'copyFilePath', payload: { file: path, row } }) },
    { label: t('file.copyRelativePath'), action: () => vscode.postMessage({ type: 'copyToClipboard', payload: { text: path } }) },
  ];
}

/** The menu of a file changed in another worktree, whose row in the graph is
 *  `row`: what reads it there. */
export function buildWorktreeFileMenu(path: string, { row, oldPath, staged, openDiff }: { row: string; oldPath?: string; staged?: boolean; openDiff: () => void }): MenuItem[] {
  const vscode = getVsCodeApi();
  return [
    { label: t('file.open'), action: () => vscode.postMessage({ type: 'openFile', payload: { file: path, ref: row } }) },
    { label: t('file.openChanges'), action: openDiff },
    { label: t('file.openExternalDiff'), action: () => vscode.postMessage({ type: 'openExternalDiff', payload: { file: path, oldPath, staged, target: { hash: row } } }) },
    MENU_SEPARATOR,
    ...pathMenuItems(path, row),
  ];
}

/** Mark the commits that changed a file. `from`: a commit that has it. */
function showFileHistory(path: string, from?: string): void {
  // They are in the graph, which a full screen details panel covers.
  uiStore.commitDetailFullscreen = false;
  uiStore.fullscreenForDiff = false;
  fileHistoryStore.open(path, from);
}

/** What a changed file's menu needs from the details panel around it. */
export interface CommitFileMenuContext {
  /** The commit shown; none when the panel compares refs. */
  commit: Commit | null | undefined;
  /** The stash the commit is, if it is one. */
  stashIndex: number | null;
  /** Whether "Reverse File" against the working tree is offered. */
  canReverse: boolean;
  /** Files selected for a multi-file patch or stash restore. */
  selectedPaths: ReadonlySet<string>;
  lfsFiles: ReadonlySet<string>;
  /** Locked LFS files and their lock owners. */
  lfsLocks: ReadonlyMap<string, string>;
  /** A renamed or copied file's path before the change. */
  oldPathOf(path: string): string | undefined;
  openDiff(path: string): void;
  reverseFile(hash: string, path: string): void;
}

/** The two sides an external diff opens for what the panel shows. */
function externalDiffTarget(commit: Commit | null | undefined): ExternalDiffTarget | null {
  if (commit) return { hash: commit.hash };
  const { comparing, compareRef1: ref1, compareRef2: ref2 } = uiStore;
  return comparing && ref1 ? { ref1, ref2: ref2 === 'working' ? null : ref2 } : null;
}

/** The menu of a changed file in a commit, stash or ref comparison. */
export function buildCommitFileMenu(path: string, ctx: CommitFileMenuContext): MenuItem[] {
  const vscode = getVsCodeApi();
  const { commit, stashIndex, selectedPaths } = ctx;
  // A right-click inside a multi-file selection acts on the whole selection.
  const multi = selectedPaths.has(path) && selectedPaths.size >= 2;
  const items: MenuItem[] = [];

  // The ref lets the backend fall back to the file at this commit when it's
  // no longer in the working tree (#122).
  items.push({
    label: t('file.open'),
    action: () => {
      const ref = commit
        ? commit.hash
        : uiStore.comparing
          ? (uiStore.compareRef2 && uiStore.compareRef2 !== 'working' ? uiStore.compareRef2 : uiStore.compareRef1)
          : undefined;
      vscode.postMessage({ type: 'openFile', payload: ref ? { file: path, ref } : { file: path } });
    },
  });
  // As of the commit, unlike Open File: that one is to edit, this is what the
  // diff beside it is about.
  if (uiStore.previewExtensions.includes(extensionOf(path))) {
    items.push({
      label: t('file.preview'),
      action: () => {
        const newer = uiStore.comparing ? uiStore.compareRef2 || uiStore.compareRef1 : null;
        const ref = commit ? commit.hash : newer === 'working' ? null : newer;
        vscode.postMessage({ type: 'openPreview', payload: ref ? { file: path, ref } : { file: path } });
      },
    });
  }
  items.push({ label: t('file.openChanges'), action: () => ctx.openDiff(path) });

  // External diff tool - the escape hatch for binary files the built-in text
  // diff can't render (#83), for the same two sides as Open Changes.
  const target = externalDiffTarget(commit);
  if (target) {
    items.push({
      label: t('file.openExternalDiff'),
      action: () => vscode.postMessage({ type: 'openExternalDiff', payload: { file: path, oldPath: ctx.oldPathOf(path), target } }),
    });
  }

  // Of one file at a time. From a stash there is only the branch it was made
  // on to look through: the stash's own commits aren't part of the history.
  if (!multi) {
    items.push({
      label: t('file.history'),
      action: () => {
        const older = ctx.oldPathOf(path);
        if (stashIndex !== null) showFileHistory(older ?? path);
        else showFileHistory(path, commit?.hash ?? (uiStore.compareRef2 && uiStore.compareRef2 !== 'working' ? uiStore.compareRef2 : uiStore.compareRef1) ?? undefined);
      },
    });
  }

  // Reverse this file's change against the working tree.
  if (commit && ctx.canReverse) {
    const hash = commit.hash;
    items.push(MENU_SEPARATOR);
    items.push({ label: t('file.reverseFile'), danger: true, action: () => ctx.reverseFile(hash, path) });
  }

  const paths = multi ? [...selectedPaths] : [path];

  // Create Patch (committed view only)
  if (commit) {
    const hash = commit.hash;
    items.push(MENU_SEPARATOR);
    items.push({
      label: multi
        ? t('file.createPatchFromSelected', { count: String(selectedPaths.size) })
        : t('file.createPatch'),
      action: () => vscode.postMessage({ type: 'saveCommitPatch', payload: { hash, paths } }),
    });
  }

  // Restore from stash (stash commits only)
  if (commit && stashIndex !== null) {
    const stash = { hash: commit.hash, index: stashIndex, message: commit.subject };
    items.push(MENU_SEPARATOR);
    items.push({
      label: multi
        ? t('file.restoreStashFromSelected', { count: String(selectedPaths.size) })
        : t('file.restoreStashFile'),
      action: () => modalStore.openStashRestore(stash, paths),
    });
  }

  // LFS actions - only for LFS files
  if (ctx.lfsFiles.has(path)) {
    items.push(MENU_SEPARATOR);
    if (ctx.lfsLocks.has(path)) {
      items.push({ label: t('lfs.unlock'), action: () => vscode.postMessage({ type: 'lfsUnlock', payload: { file: path } }) });
      items.push({
        label: t('lfs.unlockForce'),
        danger: true,
        action: () => vscode.postMessage({ type: 'lfsUnlock', payload: { file: path, force: true } }),
      });
    } else {
      items.push({ label: t('lfs.lock'), action: () => vscode.postMessage({ type: 'lfsLock', payload: { file: path } }) });
    }
  }

  items.push(MENU_SEPARATOR, ...pathMenuItems(path));
  return items;
}

/** The context menu of a folder in a commit's changed files. */
export function buildCommitFolderMenu(folder: string, { hash, subject }: Pick<Commit, 'hash' | 'subject'>, stashIndex: number | null): MenuItem[] {
  const items: MenuItem[] = [{
    label: t('file.createPatchFromFolder'),
    action: () => getVsCodeApi().postMessage({ type: 'saveCommitPatch', payload: { hash, paths: [folder] } }),
  }];
  if (stashIndex !== null) {
    const stash = { hash, index: stashIndex, message: subject };
    items.push(MENU_SEPARATOR);
    items.push({
      label: t('file.restoreStashFromFolder'),
      action: () => modalStore.openStashRestore(stash, [folder]),
    });
  }
  return items;
}
