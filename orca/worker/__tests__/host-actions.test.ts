import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setRepoHostSource } from '../../../src/git/current-host';
import { localRepoHost } from '../../../src/git/local-repo-host';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { EditorHost } from '../../../src/panels/open-in-editor';
import { initL10n } from '../../../src/utils/l10n';
import { orcaHostActions } from '../host-actions';
import { text } from '../strings';
import { ColorThemeKind, connectHost, EventEmitter } from '../vscode';
import { currentHost, runInScope, type PanelScope } from '../vscode/scope';
import { orcaCli } from '../orca-cli';
import { Workspaces } from '../workspaces';
import { fakeOrca } from './fake-orca';
import { revealFile } from '../reveal-file';

vi.mock('../reveal-file', () => ({ revealFile: vi.fn() }));

let root: string;
let orca: ReturnType<typeof fakeOrca>;
const runTask = vi.fn<PanelScope['runTask']>();
const notify = vi.fn();
const post = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  runTask.mockResolvedValue(null);
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-host-')));
  mkdirSync(join(root, 'repo', 'inner'), { recursive: true });
  writeFileSync(join(root, 'repo', 'inner', 'a b.ts'), '');
  writeFileSync(join(root, 'outside.ts'), '');
  orca = fakeOrca([{ id: 'outer', path: join(root, 'repo'), hostId: null }, { id: 'inner', path: join(root, 'repo', 'inner'), hostId: 'local' }]);
  connectHost({ language: 'en', root: '', openSourceControl: async () => {}, log: () => {} });
  setRepoHostSource(currentHost);
  initL10n(join(__dirname, '../../..'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const editorHost = { resolveRepoRelativePath: (file: string) => join(root, 'repo', file), post } as unknown as EditorHost;
const inTab = <T>(run: (actions: ReturnType<typeof orcaHostActions>) => T, host = localRepoHost, cli = orcaCli(null)) =>
  runInScope({ folder: join(root, 'repo'), host, themeKind: ColorThemeKind.Dark, themeChanged: new EventEmitter(), notify, runTask }, () => run(orcaHostActions(orca.api, new Workspaces(orca.api, cli))));
const opened = () => orca.calls.filter(([method]) => !['workspace.list', 'workspace.readContext'].includes(method));

describe('orcaHostActions', () => {
  it('opens a file in the innermost workspace that holds it', async () => {
    await inTab(a => a.openFile(editorHost, 'inner/a b.ts', 'abc'));
    await inTab(a => a.openConflictFile(join(root, 'repo', 'inner', 'a b.ts')));
    expect(opened()).toEqual(Array(2).fill(['editor.open', { workspaceId: 'inner', path: 'a b.ts' }]));
  });

  it('offers the path of a file outside every workspace', async () => {
    const path = join(root, 'outside.ts');
    runTask.mockResolvedValueOnce('Copy Path').mockResolvedValueOnce('done');
    await inTab(a => a.openConflictFile(path));
    expect(opened()).toEqual([]);
    expect(runTask.mock.calls.map(([task]) => task)).toMatchObject([
      { kind: 'ask', message: text('fileOutsideWorkspace', 'en', path), buttons: ['Copy Path'] }, { kind: 'copy', text: path },
    ]);
  });

  it('shows the diff of a file only an older commit has, and says when there is none', async () => {
    await inTab(a => a.openFile(editorHost, 'gone.ts', 'abc'));
    await inTab(a => a.openDiff(editorHost, { file: 'x.ts', commitHash: 'abc' }));
    expect(post.mock.calls).toEqual([
      [{ type: 'showFileDiff', payload: { file: 'gone.ts' } }], [{ type: 'showFileDiff', payload: { file: 'x.ts' } }],
    ]);
    await inTab(a => a.openFile(editorHost, 'gone.ts'));
    expect(notify).toHaveBeenCalledWith('warning', expect.stringContaining("'gone.ts'"));
  });

  it('shows a worktree that is a workspace in Orca, and the path of another', async () => {
    await inTab(a => a.openWorktree(join(root, 'repo', 'inner')));
    expect(opened()).toEqual([['workspace.open', { workspaceId: 'inner' }]]);
    await inTab(a => a.openWorktree('/elsewhere'));
    expect(runTask).toHaveBeenCalledWith(expect.objectContaining({ message: text('worktreeNotOpen', 'en', '/elsewhere') }));
  });

  it('shows a worktree on a server that Orca runs on through the CLI, and its path when that fails', async () => {
    const showWorktree = vi.fn(async () => true);
    const cli = { ...orcaCli(null), environments: async () => [{ id: 'e1', name: 'web', host: 'ssh:t1' }], worktrees: async () => [{ id: 'r::/srv/a', path: '/srv/a' }], showWorktree };
    const open = () => inTab(a => a.openWorktree('/srv/a'), { ...localRepoHost, id: 'ssh:t1' }, cli);
    await open();
    expect(showWorktree).toHaveBeenCalledExactlyOnceWith('e1', 'r::/srv/a');
    expect(opened()).toEqual([]);
    expect(runTask).not.toHaveBeenCalled();
    showWorktree.mockResolvedValue(false);
    await open();
    expect(runTask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: text('worktreeNotShown', 'en', '/srv/a') }));
  });

  it('shows a file in WSL in the file manager, but not one on a server', async () => {
    const on = (id: string) => inTab(a => a.revealInFileManager('/srv/a'), { ...localRepoHost, id });
    await on('wsl:ubuntu');
    expect(revealFile).toHaveBeenCalledExactlyOnceWith('\\\\wsl.localhost\\ubuntu\\srv\\a');
    await on('ssh:t1');
    expect(revealFile).toHaveBeenCalledTimes(1);
    expect(runTask).toHaveBeenCalledWith(expect.objectContaining({ message: text('revealOnServer', 'en', '/srv/a') }));
  });

  it('hands over a patch byte for byte, but not one Orca would refuse', async () => {
    const save = (content: string) => inTab(a => a.saveFile({ folder: '/', name: 'a.patch', content, encoding: 'latin1' }));
    await save('a\xff');
    expect(runTask).toHaveBeenCalledWith({ kind: 'saveAs', name: 'a.patch', mimeType: 'text/x-patch', base64: Buffer.from([0x61, 0xff]).toString('base64') });
    await expect(save('x'.repeat(64 * 1024 * 1024 + 1))).rejects.toThrow(text('fileTooLarge', 'en', 'a.patch'));
    expect(runTask).toHaveBeenCalledTimes(1);
  });
});
