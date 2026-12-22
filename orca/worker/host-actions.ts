import { access, realpath } from 'fs/promises';
import { relative, sep } from 'path';
import * as vscode from 'vscode';
import type { HostActions } from '../../src/host/host-actions';
import { MainPanel } from '../../src/panels/MainPanel';
import { t } from '../../src/utils/l10n';
import { pathBelow, samePath } from '../../src/utils/path';
import { isLocal } from './graph-tabs';
import type { OrcaWorkerApi, OrcaWorkspace } from './orca-api';
import { revealFile } from './reveal-file';
import { text, type StringKey } from './strings';
import { currentScope } from './vscode/scope';

/** What Orca's save dialog takes. */
const MAX_SAVE_BYTES = 64 * 1024 * 1024;

const say = (key: StringKey, ...args: string[]) => text(key, vscode.env.language, ...args);

const exists = (path: string) => access(path).then(() => true, () => false);
/** Also for a path that is gone. */
const canonical = (path: string) => realpath(path).catch(() => path);

/** Says what could not be opened, with a button that copies its path. */
async function offerPath(message: string, path: string): Promise<void> {
  if (await vscode.window.showWarningMessage(message, say('copyPath'))) {
    await vscode.env.clipboard.writeText(path);
  }
}

export function orcaHostActions(orca: OrcaWorkerApi): HostActions {
  const localWorkspaces = async () => (await orca.host.call('workspace.list')).workspaces.filter(isLocal);

  /** The innermost workspace that holds a file, and the file's path in it. */
  async function placeOf(fullPath: string): Promise<{ workspace: OrcaWorkspace; path: string } | null> {
    const file = await canonical(fullPath);
    const roots = await Promise.all((await localWorkspaces()).map(async workspace => ({ workspace, root: await canonical(workspace.path) })));
    const [innermost] = roots.filter(({ root }) => pathBelow(file, root)).sort((a, b) => b.root.length - a.root.length);
    return innermost ? { workspace: innermost.workspace, path: relative(innermost.root, file).split(sep).join('/') } : null;
  }

  async function openInEditor(fullPath: string): Promise<void> {
    const place = await placeOf(fullPath);
    if (place) await orca.host.call('editor.open', { workspaceId: place.workspace.id, path: place.path });
    else await offerPath(say('fileOutsideWorkspace', fullPath), fullPath);
  }

  return {
    openFile: async (host, file, ref) => {
      const fullPath = host.resolveRepoRelativePath(file, 'openFile');
      if (await exists(fullPath)) await openInEditor(fullPath);
      // Orca's editor has no view of a file's older content; the diff has it.
      else if (ref) host.post({ type: 'showFileDiff', payload: { file } });
      else void vscode.window.showWarningMessage(t('fileNotFoundToOpen', file));
    },

    // Orca has no diff tab for commits: the panel's own diff, made large.
    openDiff: async (host, { file }) => host.post({ type: 'showFileDiff', payload: { file } }),

    openStashDiff: async (git, { hash }) => {
      MainPanel.revealInGraph(vscode.Uri.file('/'), git.rootPath, hash, { fullscreen: true });
    },

    openConflictFile: openInEditor,

    openWorktree: async path => {
      const workspace = (await localWorkspaces()).find(w => samePath(w.path, path));
      if (workspace) await orca.host.call('workspace.open', { workspaceId: workspace.id });
      else await offerPath(say('worktreeNotOpen', path), path);
    },

    revealInFileManager: revealFile,

    saveFile: async ({ name, content, encoding }) => {
      const bytes = Buffer.from(content, encoding);
      if (bytes.length > MAX_SAVE_BYTES) throw new Error(say('fileTooLarge', name));
      await currentScope()?.runTask({ kind: 'saveAs', name, mimeType: 'text/x-patch', base64: bytes.toString('base64') });
    },

    // Orca has no folder dialog, and a terminal would need the permission to
    // type into every terminal the user has.
    pickFolder: null,
    runInTerminal: null,
  };
}
