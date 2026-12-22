import * as vscode from 'vscode';
import { access } from 'fs/promises';
import { openPreview } from '../host/file-previews';
import { t } from '../utils/l10n';
import { toGitUri } from '../utils/git-uri';
import type { PanelContext } from './handlers/context';

/** What opening files and diffs in the editor needs from the panel. */
export type EditorHost = Pick<PanelContext, 'gitService' | 'resolveRepoRelativePath' | 'abbrev' | 'post'>;

/**
 * Build a `git:` diff URI for `file` at `ref`, falling back to the empty tree
 * when the file doesn't exist there. A file added or deleted across a diff is
 * absent on one side; the built-in git content provider renders a missing
 * file as empty content *only* for the empty-tree ref and throws
 * `FileNotFound` (surfaced as "cannot open editor, file not found") for any
 * other ref. `ref === ''` is the index.
 */
async function toGitDiffUri(git: EditorHost['gitService'], fullPath: string, file: string, ref: string): Promise<vscode.Uri> {
  const usableRef = (await git.fileExistsAtRef(ref, file))
    ? ref
    : await git.getEmptyTreeRef();
  return toGitUri(fullPath, usableRef);
}

/** The path a diff's left (older) side reads: a renamed file's old path,
 *  where the file lived before the change, else the file itself. */
function oldSide(host: EditorHost, file: string, oldPath: string | undefined, op: string): { file: string; fullPath: string } {
  if (!oldPath || oldPath === file) return { file, fullPath: host.resolveRepoRelativePath(file, op) };
  return { file: oldPath, fullPath: host.resolveRepoRelativePath(oldPath, op) };
}

/** The working-tree file URI, or an empty `git:` URI when the file is gone
 *  from disk (e.g. an unstaged deletion) so the diff renders it as removed. */
async function workingTreeDiffUri(git: EditorHost['gitService'], fullPath: string): Promise<vscode.Uri> {
  return await workingTreeUri(fullPath) ?? toGitUri(fullPath, await git.getEmptyTreeRef());
}

/** The working-tree copy of a file, or undefined when it is gone. */
async function workingTreeUri(fullPath: string): Promise<vscode.Uri | undefined> {
  try {
    await access(fullPath);
    return vscode.Uri.file(fullPath);
  } catch {
    return undefined;
  }
}

/** A read-only `git:` view of a file at `ref`, or at its parent when `ref`
 *  itself deleted the file; undefined when neither has it. */
async function uriAtRef(git: EditorHost['gitService'], fullPath: string, file: string, ref: string): Promise<vscode.Uri | undefined> {
  if (await git.fileExistsAtRef(ref, file)) return toGitUri(fullPath, ref);
  const parentRef = await git.resolveDiffBaseRef(ref);
  return await git.fileExistsAtRef(parentRef, file) ? toGitUri(fullPath, parentRef) : undefined;
}

/**
 * Open a repo file in the editor (#122). The working-tree copy is preferred;
 * when it is gone (deleted or renamed since `ref`, or `ref` is on another
 * branch) fall back to the file at `ref`.
 */
export async function openFileInEditor(host: EditorHost, file: string, ref?: string): Promise<void> {
  const fullPath = host.resolveRepoRelativePath(file, 'openFile');
  const uri = await workingTreeUri(fullPath) ?? (ref ? await uriAtRef(host.gitService, fullPath, file, ref) : undefined);
  if (!uri) {
    void vscode.window.showWarningMessage(t('fileNotFoundToOpen', file));
    return;
  }
  // `vscode.open` (not showTextDocument) so binary files such as images open
  // in their default editor instead of failing as "binary, cannot be opened
  // as text".
  await vscode.commands.executeCommand('vscode.open', uri, { preview: false });
}

/** Open a preview of a repo file (Markdown rendered, say) as of `ref`, or of
 *  the working-tree copy without one. */
export async function previewFileInEditor(host: EditorHost, file: string, ref?: string): Promise<void> {
  const fullPath = host.resolveRepoRelativePath(file, 'openPreview');
  const uri = ref ? await uriAtRef(host.gitService, fullPath, file, ref) : await workingTreeUri(fullPath);
  if (uri) await openPreview(uri);
  else void vscode.window.showWarningMessage(t('fileNotFoundToOpen', file));
}

export async function openDiffInEditor(
  host: EditorHost,
  file: string,
  commitHash: string,
  oldPath?: string,
): Promise<void> {
  // Validate that the webview-supplied path stays inside the repo before
  // we feed it to vscode.diff / build URIs. resolveRepoRelativePath throws
  // on traversal (`../etc/passwd`) and absolute paths.
  const fullPath = host.resolveRepoRelativePath(file, 'openDiff');

  // Commit diff: parent vs commit. Resolve the parent to a full SHA — the
  // `<sha>~1` shorthand isn't understood by markdown-diff tooling (#51).
  const left = oldSide(host, file, oldPath, 'openDiff');
  const [leftUri, rightUri, label] = await Promise.all([
    host.gitService.resolveDiffBaseRef(commitHash).then(parentRef => toGitDiffUri(host.gitService, left.fullPath, left.file, parentRef)),
    toGitDiffUri(host.gitService, fullPath, file, commitHash),
    host.abbrev(commitHash),
  ]);
  await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, `${file} (${label})`);
}

export async function openCompareDiffInEditor(host: EditorHost, file: string, ref1: string, ref2: string, oldPath?: string): Promise<void> {
  // Same validation as openDiffInEditor — the path must stay inside the repo
  // before being embedded in the diff editor and the content-provider URI.
  const fullPath = host.resolveRepoRelativePath(file, 'openCompareDiff');
  const left = oldSide(host, file, oldPath, 'openCompareDiff');
  // A multi-selection compares from its oldest commit's parent, written
  // `<commit>^`: resolved as a commit diff's base, so a root commit's (which
  // has none) is the empty tree instead of a ref git can't read.
  const base = ref1.endsWith('^') ? await host.gitService.resolveDiffBaseRef(ref1.slice(0, -1)) : ref1;
  // ref1 = 'working' means compare ref2 against working tree
  if (base === 'working' || ref2 === 'working') {
    const commitRef = base === 'working' ? ref2 : base;
    const [commitUri, workingUri, label] = await Promise.all([
      toGitDiffUri(host.gitService, left.fullPath, left.file, commitRef),
      workingTreeDiffUri(host.gitService, fullPath),
      host.abbrev(commitRef),
    ]);
    await vscode.commands.executeCommand('vscode.diff', commitUri, workingUri, t('diffAgainstWorkingTree', file, label));
  } else {
    const [leftUri, rightUri, label1, label2] = await Promise.all([
      toGitDiffUri(host.gitService, left.fullPath, left.file, base),
      toGitDiffUri(host.gitService, fullPath, file, ref2),
      host.abbrev(base),
      host.abbrev(ref2),
    ]);
    await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, `${file} (${label1} ↔ ${label2})`);
  }
}
