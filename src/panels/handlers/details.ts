import * as vscode from 'vscode';
import { posix } from 'path';
import { currentRepoHost } from '../../git/current-host';
import { MAX_IMAGE_BYTES } from '../../git/git-objects';
import { imageMimeType } from '../../git/image-types';
import { diffForFile, renamePaths } from '../../git/git-diff';
import type { FileLines } from '../../git/types';
import { errorMessageOf } from '../../utils/error-message';
import { logWarning } from '../../utils/log';
import { t } from '../../utils/l10n';
import type { MessageHandlers } from './context';
import { stashRef } from '../../git/ref-names';
import { hostActions } from '../../host/host-actions';
import { isWorktreeRow, rowOfIndexRef } from '../../git/uncommitted';
import type { PanelContext } from './context';
import type { EditorHost } from '../open-in-editor';

/** The commit details panel: file lists, diffs, opening files and diffs in the editor, patches, signatures. */
/** Tell the view that waits for this read when it fails. The error is still
 *  thrown, to be reported as any other. */
async function orElse<T>(read: Promise<T>, onFail: () => void): Promise<T> {
  try {
    return await read;
  } catch (err) {
    onFail();
    throw err;
  }
}

/** Follow a file list with the lines its files gained and lost, unless another
 *  list was asked for meanwhile. The list is of use without them. */
async function postLines(ctx: PanelContext, ticket: number, hash: string, read: () => Promise<FileLines[]>): Promise<void> {
  try {
    const lines = await read();
    if (ctx.sequences.commitFiles.isCurrent(ticket)) ctx.post({ type: 'fileLinesData', payload: { hash, lines } });
  } catch (err) {
    logWarning('counting the changed lines failed', err);
  }
}

/** Where the files of `row` are: another worktree, or the open one without a row. */
const placeOf = (ctx: PanelContext, row: string | undefined): EditorHost =>
  row !== undefined && isWorktreeRow(row) ? ctx.worktreeChanges.place(row) : ctx;

export const detailsHandlers = {
  getCommitDiff: async (ctx, message) => {
    // Guard against rapid clicks on different commits: only the most
    // recently requested file list is delivered to the webview.
    const ticket = ctx.sequences.commitFiles.issue();
    const { hash } = message.payload;
    ctx.worktreeChanges.onViewed(hash);
    const worktree = isWorktreeRow(hash) ? ctx.worktreeChanges.place(hash).gitService : null;
    const commitFiles = worktree ? (await worktree.uncommittedChanges()).files : await ctx.gitService.showCommitFiles(hash);
    if (!ctx.sequences.commitFiles.isCurrent(ticket)) return;
    ctx.post({
      type: 'commitDiffData',
      payload: { hash, files: commitFiles },
    });
    await postLines(ctx, ticket, hash, () => (worktree ? worktree.uncommittedLines() : ctx.gitService.commitLines(hash)));
  },

  getGrammar: async (ctx, message) => {
    await ctx.postGrammar(message.payload.requestId, message.payload.languageId);
  },

  getFileDiff: async (ctx, message) => {
    const ticket = ctx.sequences.fileDiff.issue();
    const { hash, file, oldPath, staged } = message.payload;
    const read = isWorktreeRow(hash)
      ? ctx.worktreeChanges.place(hash).gitService.uncommittedFileDiff(file, staged === true, oldPath)
      : ctx.gitService.showCommitDiff(hash, file, oldPath);
    const diffs = await orElse(read, () => {
      if (ctx.sequences.fileDiff.isCurrent(ticket)) ctx.post({ type: 'fileDiffData', payload: { hash, file, staged, diff: null, failed: true } });
    });
    if (!ctx.sequences.fileDiff.isCurrent(ticket)) return;
    ctx.post({ type: 'fileDiffData', payload: { hash, file, staged, diff: diffForFile(diffs, file) } });
  },

  // A 3+ commit selection: the file list now, each file's per-commit
  // diffs when it is opened (getMultiCommitFileSections).
  getMultiCommitFiles: async (ctx, message) => {
    const ticket = ctx.sequences.commitFiles.issue();
    const files = await ctx.gitService.multiCommitFiles(message.payload.hashes);
    if (!ctx.sequences.commitFiles.isCurrent(ticket)) return;
    ctx.post({ type: 'multiCommitFilesData', payload: { files } });
    await postLines(ctx, ticket, '', () => ctx.gitService.multiCommitLines(message.payload.hashes));
  },

  getMultiCommitFileSections: async (ctx, message) => {
    const { file, commits } = message.payload;
    const ticket = ctx.sequences.fileDiff.issue();
    const sections = await orElse(ctx.gitService.multiCommitFileSections(file, commits), () => {
      if (ctx.sequences.fileDiff.isCurrent(ticket)) ctx.post({ type: 'multiCommitFileSectionsData', payload: { file, commits, sections: [], failed: true } });
    });
    if (!ctx.sequences.fileDiff.isCurrent(ticket)) return;
    ctx.post({ type: 'multiCommitFileSectionsData', payload: { file, commits, sections } });
  },

  getUncommittedDiff: async (ctx) => {
    // Asked for after every repo change: an older answer landing last would
    // show the staged count from before the newer change.
    const ticket = ctx.sequences.uncommitted.issue();
    const result = await ctx.gitService.getUncommittedDiff();
    if (!ctx.sequences.uncommitted.isCurrent(ticket)) return;
    ctx.post({ type: 'uncommittedDiffData', payload: result });
  },

  openDiff: async (ctx, message) => {
    const { file, oldPath, staged, ref1, ref2, commitHash } = message.payload;
    if (commitHash && isWorktreeRow(commitHash)) await hostActions().openDiff(ctx, { file, oldPath, worktree: ctx.worktreeChanges.place(commitHash), staged: staged === true });
    else if (ref1 && ref2) await hostActions().openDiff(ctx, { file, oldPath, from: ref1, to: ref2 });
    else if (commitHash) await hostActions().openDiff(ctx, { file, oldPath, commitHash });
  },

  openExternalDiff: async (ctx, message) => {
    // Hand one changed file to git's configured difftool (#83) - binary
    // files in particular can't be shown in VS Code's text diff. The
    // service spawns the GUI detached and returns once it has launched;
    // with no difftool configured, or only a terminal one, it launches nothing.
    try {
      const file = ctx.assertSafeArgPath(message.payload.file, 'openExternalDiff');
      const { target, oldPath } = message.payload;
      const inWorktree = 'hash' in target && isWorktreeRow(target.hash);
      const place = placeOf(ctx, inWorktree ? target.hash : undefined);
      place.resolveRepoRelativePath(file, 'openExternalDiff');
      if (oldPath) place.resolveRepoRelativePath(oldPath, 'openExternalDiff');
      const outcome = await place.gitService.openExternalDiff(inWorktree ? { staged: message.payload.staged === true } : target, file, oldPath);
      if (outcome === 'none') {
        void vscode.window.showWarningMessage(t('externalDiffToolNotConfigured'));
      } else if (outcome === 'terminal') {
        void vscode.window.showWarningMessage(t('externalDiffToolTerminalOnly'));
      } else if (outcome === 'remote') {
        void vscode.window.showWarningMessage(t('externalDiffToolRemote'));
      } else if (outcome === 'unchanged') {
        void vscode.window.showInformationMessage(t('externalDiffUnchanged', file));
      }
    } catch (err) {
      void vscode.window.showErrorMessage(
        t('externalDiffFailed', errorMessageOf(err)),
      );
    }
  },

  openFile: async (ctx, message) => {
    const { file, ref } = message.payload;
    if (ref !== undefined && isWorktreeRow(ref)) await hostActions().openFile(ctx.worktreeChanges.place(ref), file);
    else await hostActions().openFile(ctx, file, ref);
  },

  openPreview: async (ctx, message) => {
    await hostActions().preview?.open(ctx, message.payload.file, message.payload.ref);
  },

  revealInExplorer: async (ctx, message) => {
    const fullPath = placeOf(ctx, message.payload.row).resolveRepoRelativePath(message.payload.file, 'revealInExplorer');
    // The file managers do nothing for a path that isn't there, such as a file of another branch.
    if (!await currentRepoHost().exists(fullPath)) {
      void vscode.window.showWarningMessage(t('fileNotInWorkingTree', message.payload.file));
      return;
    }
    await hostActions().revealInFileManager(fullPath);
  },

  copyFilePath: async (ctx, message) => {
    const fullPath = placeOf(ctx, message.payload.row).resolveRepoRelativePath(message.payload.file, 'copyFilePath');
    await vscode.env.clipboard.writeText(fullPath);
    ctx.postOperationComplete('copied');
    // Still of use, but nothing is there to open.
    if (!await currentRepoHost().exists(fullPath)) {
      void vscode.window.showInformationMessage(t('copiedPathNotInWorkingTree', message.payload.file));
    }
  },

  showTagDetails: async (ctx, message) => {
    const tags = await ctx.gitService.tags();
    const tag = tags.find(t => t.name === message.payload.name);
    if (tag) {
      ctx.post({ type: 'tagDetailsData', payload: tag });
    }
  },

  getCommitData: async (ctx, message) => {
    const commit = await ctx.gitService.searchByHash(message.payload.hash);
    if (commit) {
      ctx.post({ type: 'commitData', payload: { commit } });
    }
  },

  getSignatureStatuses: async (ctx, message) => {
    // Visible graph rows, batched by the webview (issue #73).
    const statuses = await ctx.gitService.getSignatureStatuses(message.payload.hashes);
    // `requested` lets the webview tell a failed hash from one still in flight.
    ctx.post({ type: 'signatureStatuses', payload: { statuses, requested: message.payload.hashes } });
  },

  getCommitSignature: async (ctx, message) => {
    const signature = await ctx.gitService.getCommitSignature(message.payload.hash);
    ctx.post({ type: 'commitSignatureData', payload: { hash: message.payload.hash, signature } });
  },

  saveCommitPatch: async (ctx, message) => {
    const { hash, paths } = message.payload;
    const patch = await ctx.gitService.formatPatch(hash, paths);
    const isSubset = Array.isArray(paths) && paths.length > 0;
    const fileName = `${await ctx.abbrev(hash)}${isSubset ? '-partial' : ''}.patch`;
    await hostActions().saveFile({ folder: ctx.repoPath, name: fileName, content: patch, encoding: 'latin1' });
  },

  restoreStashFiles: async (ctx, message) => {
    const { hash, index, paths: stashPaths } = message.payload;
    await ctx.gitService.stashRestoreFiles(hash, stashPaths);
    ctx.postOperationComplete('restoreStashFiles');
    // List up to 3 file names; collapse the rest into a "+N more" suffix
    // so the toast stays a single readable line.
    const MAX_LISTED = 3;
    const names = stashPaths.map(p => posix.basename(p));
    let fileList = names.slice(0, MAX_LISTED).join(', ');
    if (names.length > MAX_LISTED) {
      fileList += t('stashFilesRestoredMore', String(names.length - MAX_LISTED));
    }
    void vscode.window.showInformationMessage(
      t('stashFilesRestored', String(stashPaths.length), stashRef(index), fileList),
    );
    await ctx.refreshAll();
  },

  reverseCommitChanges: async (ctx, message) => {
    const { commit, file, oldPath, hunkIndex, lineIndices } = message.payload;
    await ctx.gitService.reverseCommitChanges(commit, file, { hunkIndex, lineIndices }, oldPath);
    ctx.postOperationComplete('reverseCommitChanges');
    void vscode.window.showInformationMessage(t('reversedFileChange', posix.basename(file)));
    await ctx.refreshAll();
  },

  // Compare mode sends the file list only; each file's diff is fetched
  // when it is opened (getCompareFileDiff). Shipping every diff with both
  // sides' full text up front spawned two `git show` per changed file and
  // could push hundreds of MB over IPC for distant commits.
  // Both share getCommitDiff's guard: a slow compare that lands after a newer
  // compare or commit click must not replace that one's file list.
  compareToWorking: async (ctx, message) => {
    const ticket = ctx.sequences.commitFiles.issue();
    const workingFiles = await ctx.gitService.diffFiles(message.payload.hash);
    if (!ctx.sequences.commitFiles.isCurrent(ticket)) return;
    ctx.post({ type: 'commitDiffData', payload: { hash: '', files: workingFiles } });
    await postLines(ctx, ticket, '', () => ctx.gitService.comparedLines(message.payload.hash));
  },

  compareCommits: async (ctx, message) => {
    const ticket = ctx.sequences.commitFiles.issue();
    const compareFiles = await ctx.gitService.diffFiles(message.payload.ref1, message.payload.ref2);
    if (!ctx.sequences.commitFiles.isCurrent(ticket)) return;
    ctx.post({ type: 'commitDiffData', payload: { hash: '', files: compareFiles } });
    await postLines(ctx, ticket, '', () => ctx.gitService.comparedLines(message.payload.ref1, message.payload.ref2));
  },

  getCompareFileDiff: async (ctx, message) => {
    const { ref1, ref2, file, oldPath } = message.payload;
    const paths = renamePaths(file, oldPath);
    const ticket = ctx.sequences.fileDiff.issue();
    const read = ref2 ? ctx.gitService.diffCommits(ref1, ref2, paths) : ctx.gitService.diffCommitToWorking(ref1, paths);
    const diffs = await orElse(read, () => {
      if (ctx.sequences.fileDiff.isCurrent(ticket)) ctx.post({ type: 'fileDiffData', payload: { hash: '', file, diff: null, failed: true, compare: { ref1, ref2 } } });
    });
    if (!ctx.sequences.fileDiff.isCurrent(ticket)) return;
    const diff = diffForFile(diffs, file);
    ctx.post({ type: 'fileDiffData', payload: { hash: '', file, diff, compare: { ref1, ref2 } } });
  },

  // --- Image Diff ---
  getImageAtRef: async (ctx, message) => {
    const { ref, path: filePath } = message.payload;
    const mimeType = imageMimeType(filePath);

    try {
      let base64: string;
      const indexOf = rowOfIndexRef(ref);
      if (indexOf !== null) {
        base64 = await ctx.worktreeChanges.place(indexOf).gitService.getImageBase64('', filePath);
      } else if (ref === 'working' || isWorktreeRow(ref)) {
        const fullPath = placeOf(ctx, ref).resolveRepoRelativePath(filePath, 'getImageAtRef');
        // Same cap as an image read from git: a huge file isn't shipped to the webview.
        const { repoHost } = ctx.gitService;
        const size = (await repoHost.stat(fullPath))?.size;
        if (size !== undefined && size > MAX_IMAGE_BYTES) throw new Error('Image file too large');
        base64 = (await repoHost.readFile(fullPath)).toString('base64');
      } else {
        base64 = await ctx.gitService.getImageBase64(ref, filePath);
      }
      ctx.post({
        type: 'imageData',
        payload: { ref, path: filePath, base64, mimeType },
      });
    } catch {
      ctx.post({
        type: 'imageData',
        payload: { ref, path: filePath, base64: '', mimeType },
      });
    }
  },
} satisfies MessageHandlers;
