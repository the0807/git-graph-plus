import * as vscode from 'vscode';
import * as path from 'path';
import { readFile } from 'fs/promises';
import { t } from '../../utils/l10n';
import type { MessageHandlers } from './context';

/** The commit details panel: file lists, diffs, opening files and diffs in the editor, patches, signatures. */
export const detailsHandlers = {
  getCommitDiff: async (ctx, message) => {
    // Guard against rapid clicks on different commits: only the most
    // recently requested file list is delivered to the webview.
    const ticket = ctx.commitFilesSequence.issue();
    const commitFiles = await ctx.gitService.showCommitFiles(message.payload.hash);
    if (!ctx.commitFilesSequence.isCurrent(ticket)) return;
    ctx.post({
      type: 'commitDiffData',
      payload: { hash: message.payload.hash, files: commitFiles },
    });
  },

  getGrammar: async (ctx, message) => {
    await ctx.postGrammar(message.payload.requestId, message.payload.languageId);
  },

  getFileDiff: async (ctx, message) => {
    const ticket = ctx.fileDiffSequence.issue();
    const diffs = await ctx.gitService.showCommitDiff(message.payload.hash, message.payload.file);
    if (!ctx.fileDiffSequence.isCurrent(ticket)) return;
    ctx.post({
      type: 'fileDiffData',
      payload: { hash: message.payload.hash, file: message.payload.file, diff: diffs[0] || null },
    });
  },

  getMultiCommitSections: async (ctx, message) => {
    const ticket = ctx.multiCommitSectionsSequence.issue();
    const result = await ctx.gitService.multiCommitSections(message.payload.hashes);
    if (!ctx.multiCommitSectionsSequence.isCurrent(ticket)) return;
    ctx.post({
      type: 'multiCommitSectionsData',
      payload: {
        files: result.files.map(f => ({ path: f.path, status: f.status })),
        sections: result.sections,
      },
    });
  },

  getUncommittedDiff: async (ctx) => {
    const result = await ctx.gitService.getUncommittedDiff();
    ctx.post({ type: 'uncommittedDiffData', payload: result });
  },

  getUncommittedFileDiff: async (ctx, message) => {
    // Same guard as getFileDiff: rapid switching between uncommitted files
    // must not let a slow earlier diff overwrite the current selection.
    const ticket = ctx.fileDiffSequence.issue();
    const diff = await ctx.gitService.getUncommittedFileDiff(message.payload.file, message.payload.staged);
    if (!ctx.fileDiffSequence.isCurrent(ticket)) return;
    const key = (message.payload.staged ? 'staged' : 'unstaged') + ':' + message.payload.file;
    ctx.post({ type: 'fileDiffData', payload: { hash: 'UNCOMMITTED', file: message.payload.file, key, diff } });
  },

  openDiff: async (ctx, message) => {
    if (message.payload.ref1 && message.payload.ref2) {
      await ctx.openCompareDiffInEditor(message.payload.file, message.payload.ref1, message.payload.ref2);
    } else {
      await ctx.openDiffInEditor(
        message.payload.file,
        message.payload.staged ?? false,
        message.payload.commitHash,
      );
    }
  },

  openExternalDiff: async (ctx, message) => {
    // Hand one changed file to git's configured difftool (#83) - binary
    // files in particular can't be shown in VS Code's text diff. The
    // service spawns the GUI detached and returns once it has launched;
    // with no difftool configured it launches nothing and returns false.
    try {
      const file = ctx.assertSafeArgPath(message.payload.file, 'openExternalDiff');
      ctx.resolveRepoRelativePath(file, 'openExternalDiff');
      const launched = await ctx.gitService.openExternalDiff(message.payload.hash, file);
      if (!launched) {
        vscode.window.showWarningMessage(t('externalDiffToolNotConfigured'));
      }
    } catch (err) {
      vscode.window.showErrorMessage(
        t('externalDiffFailed', err instanceof Error ? err.message : String(err)),
      );
    }
  },

  openFile: async (ctx, message) => {
    await ctx.openFileInEditor(message.payload.file, message.payload.ref);
  },

  revealInExplorer: async (ctx, message) => {
    const fullPath = ctx.resolveRepoRelativePath(message.payload.file, 'revealInExplorer');
    await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(fullPath));
  },

  copyFilePath: async (ctx, message) => {
    const fullPath = ctx.resolveRepoRelativePath(message.payload.file, 'copyFilePath');
    await vscode.env.clipboard.writeText(fullPath);
    ctx.postOperationComplete('copied');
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
    ctx.post({ type: 'signatureStatuses', payload: { statuses } });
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
    const uri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(ctx.repoPath, fileName)),
      filters: { 'Patch files': ['patch'] },
    });
    if (uri) {
      await vscode.workspace.fs.writeFile(uri, Buffer.from(patch, 'latin1'));
    }
  },

  restoreStashFiles: async (ctx, message) => {
    const { index, paths: stashPaths } = message.payload;
    await ctx.gitService.stashRestoreFiles(index, stashPaths);
    ctx.postOperationComplete('restoreStashFiles');
    // List up to 3 file names; collapse the rest into a "+N more" suffix
    // so the toast stays a single readable line.
    const MAX_LISTED = 3;
    const names = stashPaths.map(p => path.basename(p));
    let fileList = names.slice(0, MAX_LISTED).join(', ');
    if (names.length > MAX_LISTED) {
      fileList += t('stashFilesRestoredMore', String(names.length - MAX_LISTED));
    }
    vscode.window.showInformationMessage(
      t('stashFilesRestored', String(stashPaths.length), `stash@{${index}}`, fileList),
    );
    await ctx.refreshAll();
  },

  reverseCommitChanges: async (ctx, message) => {
    const { commit, file, hunkIndex, lineIndices } = message.payload;
    await ctx.gitService.reverseCommitChanges(commit, file, { hunkIndex, lineIndices });
    ctx.postOperationComplete('reverseCommitChanges');
    vscode.window.showInformationMessage(t('reversedFileChange', path.basename(file)));
    await ctx.refreshAll();
  },

  // Compare mode sends the file list only; each file's diff is fetched
  // when it is opened (getCompareFileDiff). Shipping every diff with both
  // sides' full text up front spawned two `git show` per changed file and
  // could push hundreds of MB over IPC for distant commits.
  compareToWorking: async (ctx, message) => {
    const workingFiles = await ctx.gitService.diffFiles(message.payload.hash);
    ctx.post({ type: 'commitDiffData', payload: { hash: '', files: workingFiles } });
  },

  compareCommits: async (ctx, message) => {
    const compareFiles = await ctx.gitService.diffFiles(message.payload.ref1, message.payload.ref2);
    ctx.post({ type: 'commitDiffData', payload: { hash: '', files: compareFiles } });
  },

  getCompareFileDiff: async (ctx, message) => {
    const { ref1, ref2, file, oldPath } = message.payload;
    const paths = oldPath && oldPath !== file ? [oldPath, file] : [file];
    const ticket = ctx.fileDiffSequence.issue();
    const diffs = ref2
      ? await ctx.gitService.diffCommits(ref1, ref2, paths)
      : await ctx.gitService.diffCommitToWorking(ref1, paths);
    if (!ctx.fileDiffSequence.isCurrent(ticket)) return;
    const found = diffs.find(d => d.file === file || d.newFile === file) ?? diffs[0];
    // Keyed by the requested path: the webview caches diffs by `file`, and a
    // mismatch would make it ask for the same file again.
    const diff = found ? { ...found, file } : null;
    ctx.post({ type: 'fileDiffData', payload: { hash: '', file, diff, compare: { ref1, ref2 } } });
  },

  // --- File tree at commit ---
  lsTree: async (ctx, message) => {
    const entries = await ctx.gitService.lsTree(message.payload.ref, message.payload.path);
    ctx.post({ type: 'lsTreeData', payload: { ref: message.payload.ref, path: message.payload.path, entries } });
  },

  // --- Image Diff ---
  getImageAtRef: async (ctx, message) => {
    const { ref, path: filePath } = message.payload;
    const mimeMap: Record<string, string> = {
      '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.gif': 'image/gif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
      '.webp': 'image/webp', '.ico': 'image/x-icon',
    };
    const ext = '.' + filePath.split('.').pop()?.toLowerCase();
    const mimeType = mimeMap[ext] || 'image/png';

    try {
      let base64: string;
      if (ref === 'working') {
        // Read from working tree
        const fullPath = path.join(ctx.repoPath, filePath);
        const relative = path.relative(ctx.repoPath, fullPath);
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
          throw new Error('Invalid file path');
        }
        const buffer = await readFile(fullPath);
        base64 = buffer.toString('base64');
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
