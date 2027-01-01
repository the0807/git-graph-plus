import * as vscode from 'vscode';
import { currentRepoHost } from '../../src/git/current-host';
import { fileKey } from '../../src/git/uncommitted';
import type { HostActions } from '../../src/host/host-actions';
import { MainPanel } from '../../src/panels/MainPanel';
import { t } from '../../src/utils/l10n';
import { pathBelow, samePath } from '../../src/utils/path';
import type { OrcaWorkerApi } from './orca-api';
import { LOCAL } from './place';
import { revealFile } from './reveal-file';
import { text, type StringKey } from './strings';
import { currentScope } from './vscode/scope';
import { inEditor, type Workspaces } from './workspaces';
import { distroOf, toWslUnc } from './wsl/wsl-path';

/** What Orca's save dialog takes. */
const MAX_SAVE_BYTES = 64 * 1024 * 1024;

const say = (key: StringKey, ...args: string[]) => text(key, vscode.env.language, ...args);

/** Also for a path that is gone. */
const canonical = (path: string) => currentRepoHost().realPath(path).catch(() => path);

/** Says what could not be opened, with a button that copies its path. */
async function offerPath(message: string, path: string): Promise<void> {
  if (await vscode.window.showWarningMessage(message, say('copyPath'))) {
    await vscode.env.clipboard.writeText(path);
  }
}

export function orcaHostActions(orca: Pick<OrcaWorkerApi, 'host'>, workspaces: Workspaces): HostActions {
  /** Those on the machine the running code is about, with their folders. */
  const workspacesHere = async () => (await workspaces.on(currentRepoHost().id)).flatMap(workspace => (workspace.place ? [{ ...workspace, folder: workspace.place.folder }] : []));

  /** The innermost workspace that holds a file, and the file's path in it. The
   *  one in view comes first: Orca can have a folder in WSL twice. */
  async function placeOf(fullPath: string): Promise<{ workspaceId: string; path: string } | null> {
    const { path } = currentRepoHost();
    const file = await canonical(fullPath);
    const [here, inView] = await Promise.all([workspacesHere(), workspaces.inView()]);
    const roots = await Promise.all(here.map(async workspace => ({ workspace, root: await canonical(workspace.folder) })));
    const [innermost] = roots.filter(({ root }) => pathBelow(file, root))
      .sort((a, b) => b.root.length - a.root.length || Number(b.workspace.id === inView) - Number(a.workspace.id === inView));
    return innermost ? inEditor(innermost.workspace, path.relative(innermost.root, file).split(path.sep).join('/')) : null;
  }

  async function openInEditor(fullPath: string): Promise<void> {
    const place = await placeOf(fullPath);
    if (place) await orca.host.call('editor.open', place);
    else await offerPath(say('fileOutsideWorkspace', fullPath), fullPath);
  }

  return {
    openFile: async (host, file, ref) => {
      const fullPath = host.resolveRepoRelativePath(file, 'openFile');
      if (await currentRepoHost().exists(fullPath)) await openInEditor(fullPath);
      // Orca's editor has no view of a file's older content; the diff has it.
      else if (ref) host.post({ type: 'showFileDiff', payload: { file } });
      else void vscode.window.showWarningMessage(t('fileNotFoundToOpen', file));
    },

    // Orca has no diff tab for commits: the panel's own diff, made large.
    openDiff: async (host, target) => host.post({ type: 'showFileDiff', payload: { file: fileKey({ path: target.file, staged: 'staged' in target && target.staged }) } }),

    openStashDiff: async (git, { hash }) => {
      MainPanel.revealInGraph(vscode.Uri.file('/'), git.rootPath, hash, { fullscreen: true });
    },

    openConflictFile: openInEditor,

    openWorktree: async path => {
      const workspace = (await workspacesHere()).find(({ folder }) => samePath(folder, path));
      if (!workspace) await offerPath(say('worktreeNotOpen', path), path);
      else if (!await workspaces.show(workspace)) await offerPath(say('worktreeNotShown', path), path);
    },

    revealInFileManager: async path => {
      const { id } = currentRepoHost();
      const distro = distroOf(id);
      if (id === LOCAL) await revealFile(path);
      else if (distro !== null) await revealFile(toWslUnc(distro, path));
      else await offerPath(say('revealOnServer', path), path);
    },

    saveFile: async ({ name, content, encoding }) => {
      const bytes = Buffer.from(content, encoding);
      if (bytes.length > MAX_SAVE_BYTES) throw new Error(say('fileTooLarge', name));
      await currentScope()?.runTask({ kind: 'saveAs', name, mimeType: 'text/x-patch', base64: bytes.toString('base64') });
    },

    // `editor.open` takes a file, not how to show it.
    preview: null,
    // Orca has no folder dialog, and a terminal would need the permission to
    // type into every terminal the user has.
    pickFolder: null,
    runInTerminal: null,
    // Orca has no accounts to lend: `gh` or git's saved login is used.
    githubSession: null,
  };
}
