import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { localRepoHost } from '../../../../src/git/local-repo-host';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { ColorThemeKind, commands, connectHost, env, EventEmitter, l10n, RelativePattern, setLanguage, Uri, window, workspace, type CompatHost } from '..';
import { STRINGS, text } from '../../strings';
import { runInScope, type PanelScope } from '../scope';

const ROOT = resolve(__dirname, '../../../..');

let host: { [K in keyof CompatHost]: CompatHost[K] };
beforeEach(() => {
  host = {
    language: 'ko', root: ROOT,
    openSourceControl: vi.fn(async () => {}), log: vi.fn(),
  };
  connectHost(host);
});

describe('Uri', () => {
  it('round-trips a path with special characters', () => {
    const p = join(realpathSync(tmpdir()), '한글 #1 %20');
    expect(Uri.parse(Uri.file(p).toString()).fsPath).toBe(Uri.file(p).fsPath);
    if (process.platform !== 'win32') expect(Uri.file(p).fsPath).toBe(p);
  });
  it('keeps a web address whole', () => {
    expect(Uri.parse('https://example.com/a?b=1#c').toString()).toBe('https://example.com/a?b=1#c');
  });
  it('changes parts with with()', () => {
    expect(Uri.file('/r/a.txt').with({ scheme: 'git', query: 'q' })).toMatchObject({ scheme: 'git', path: '/r/a.txt', query: 'q' });
  });
  it('keeps the path of a file on a server as it is, on every platform here', () => {
    const real = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const host = { ...localRepoHost, id: 'ssh:a' };
      const scope: PanelScope = { folder: '/srv', host, themeKind: ColorThemeKind.Dark, themeChanged: new EventEmitter(), notify: vi.fn(), runTask: async () => null };
      const uri = runInScope(scope, () => Uri.file('/srv/a\\b/c'));
      expect(uri.fsPath).toBe('/srv/a\\b/c');
      expect(uri.with({ query: 'q' }).fsPath).toBe('/srv/a\\b/c');
      expect(Uri.joinPath(uri, 'd').fsPath).toBe('/srv/a\\b/c/d');
      expect(runInScope(scope, () => Uri.file('C:\\plugin')).fsPath).toBe('c:\\plugin');
      expect(Uri.file('/srv/a').fsPath).toBe('\\srv\\a');
    } finally {
      Object.defineProperty(process, 'platform', { value: real });
    }
  });
  it('joins path segments', () => {
    expect(Uri.joinPath(Uri.file('/r'), 'webview-ui', '../dist').path).toBe('/r/dist');
  });
});

describe('EventEmitter', () => {
  it('stops calling a disposed listener', () => {
    const emitter = new EventEmitter<number>();
    const listener = vi.fn();
    const subscription = emitter.event(listener);
    emitter.fire(1);
    subscription.dispose();
    emitter.fire(2);
    expect(listener.mock.calls).toEqual([[1]]);
  });
  it('goes on after a listener that throws or rejects, and logs it', async () => {
    const emitter = new EventEmitter<number>();
    const last = vi.fn();
    emitter.event(() => { throw new Error('sync'); });
    emitter.event(() => Promise.reject(new Error('async')));
    emitter.event(last);
    emitter.fire(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(last).toHaveBeenCalledOnce();
    expect(vi.mocked(host.log).mock.calls.flat().join('\n')).toMatch(/sync[\s\S]*async/);
  });
});

describe('scopes', () => {
  const scope = (folder: string, themeKind = ColorThemeKind.Dark): PanelScope => ({ folder, host: localRepoHost, themeKind, themeChanged: new EventEmitter(), notify: vi.fn(), runTask: async () => null });
  const folder = () => workspace.workspaceFolders?.[0].uri.path;

  it('gives each tab its own folder and theme, also after an await', async () => {
    const read = async () => {
      await new Promise(r => setTimeout(r, 5));
      return [folder(), window.activeColorTheme.kind];
    };
    expect(await Promise.all([
      runInScope(scope('/a'), read), runInScope(scope('/b', ColorThemeKind.Light), read), read(),
    ])).toEqual([['/a', ColorThemeKind.Dark], ['/b', ColorThemeKind.Light], [undefined, ColorThemeKind.Dark]]);
  });

  it('calls a listener in the tab that registered it', () => {
    const emitter = new EventEmitter<void>();
    const seen: unknown[] = [];
    runInScope(scope('/a'), () => emitter.event(() => { seen.push(folder()); }));
    runInScope(scope('/b'), () => emitter.fire());
    expect(seen).toEqual(['/a']);
  });
});

describe('configuration', () => {
  it('reads setting defaults from package.json, and the given default for others', () => {
    expect(workspace.getConfiguration('gitGraphPlus').get('initialCommitCount')).toBe(200);
    expect(workspace.getConfiguration().get('gitGraphPlus.initialCommitCount')).toBe(200);
    expect(workspace.getConfiguration('workbench.tree').get('indent', 8)).toBe(8);
    expect(workspace.getConfiguration('workbench').get('iconTheme')).toBeUndefined();
  });
  it('tells listeners which setting changed', async () => {
    const seen: boolean[][] = [];
    const subscription = workspace.onDidChangeConfiguration(e => {
      seen.push([e.affectsConfiguration('gitGraphPlus'), e.affectsConfiguration('gitGraphPlus.initialCommitCount'), e.affectsConfiguration('workbench'), e.affectsConfiguration('gitGraph')]);
    });
    await workspace.getConfiguration('gitGraphPlus').update('initialCommitCount', 300);
    expect(workspace.getConfiguration('gitGraphPlus').get('initialCommitCount')).toBe(300);
    expect(workspace.getConfiguration('gitGraphPlus').inspect('initialCommitCount')).toMatchObject({ defaultValue: 200, globalValue: 300 });
    await workspace.getConfiguration('gitGraphPlus').update('initialCommitCount', undefined);
    subscription.dispose();
    expect(workspace.getConfiguration('gitGraphPlus').get('initialCommitCount')).toBe(200);
    expect(seen).toEqual([[true, true, false, false], [true, true, false, false]]);
  });
});

describe('file watching', () => {
  let dir: string;
  beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-watch-'))); });
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

  it('reports files that match the pattern, and stops when disposed', async () => {
    mkdirSync(join(dir, 'refs', 'heads'), { recursive: true });
    const seen: string[] = [];
    const watcher = workspace.createFileSystemWatcher(new RelativePattern(dir, 'refs/**'));
    const note = (kind: string) => (uri: Uri) => { seen.push(`${kind} ${uri.path.slice(Uri.file(dir).path.length + 1)}`); };
    watcher.onDidCreate(note('create'));
    watcher.onDidChange(note('change'));
    watcher.onDidDelete(note('delete'));
    // The OS may take a moment to start delivering.
    await vi.waitFor(() => {
      appendFileSync(join(dir, 'refs', 'heads', 'main'), 'x');
      writeFileSync(join(dir, 'other'), 'x');
      expect(seen.some(s => s.endsWith('refs/heads/main'))).toBe(true);
    }, { timeout: 10_000, interval: 200 });
    rmSync(join(dir, 'refs', 'heads', 'main'));
    await vi.waitFor(() => expect(seen).toContain('delete refs/heads/main'), { timeout: 10_000 });
    expect(seen.filter(s => s.includes('other'))).toEqual([]);

    watcher.dispose();
    seen.length = 0;
    writeFileSync(join(dir, 'refs', 'heads', 'main'), 'y');
    await new Promise(r => setTimeout(r, 500));
    expect(seen).toEqual([]);
  });

  it('matches alternatives and single-level wildcards', async () => {
    const { globToRegExp } = await import('../watcher');
    const re = globToRegExp('worktrees/*/{HEAD,gitdir,locked}');
    expect(['worktrees/a/HEAD', 'worktrees/a/locked', 'worktrees/a/index', 'worktrees/a/b/HEAD'].map(p => re.test(p))).toEqual([true, true, false, false]);
    expect(globToRegExp('**').test('a/b.c')).toBe(true);
    expect(globToRegExp('packed-refs').test('packed-refs.lock')).toBe(false);
  });

  it('logs instead of throwing when a folder cannot be watched', () => {
    const watcher = workspace.createFileSystemWatcher(new RelativePattern(join(dir, 'missing'), '**'));
    watcher.dispose();
    expect(host.log).toHaveBeenCalledOnce();
  });
});

describe('commands', () => {
  it('runs workbench.view.scm through the host', async () => {
    await commands.executeCommand('workbench.view.scm');
    expect(host.openSourceControl).toHaveBeenCalledOnce();
  });
  it('fails on a command Orca has not, instead of doing nothing', async () => {
    await expect(commands.executeCommand('vscode.diff')).rejects.toThrow('vscode.diff');
  });
});

describe('messages and languages', () => {
  const inTab = <T>(runTask: PanelScope['runTask'], run: () => T, notify = vi.fn()) =>
    runInScope({ folder: '/r', host: localRepoHost, themeKind: ColorThemeKind.Dark, themeChanged: new EventEmitter(), notify, runTask }, run);

  it('shows a message in the tab, and asks one that has buttons', async () => {
    const notify = vi.fn();
    const runTask = vi.fn<PanelScope['runTask']>(async () => 'Yes');
    await inTab(runTask, () => window.showWarningMessage('m'), notify);
    expect(notify).toHaveBeenCalledWith('warning', 'm');
    expect(runTask).not.toHaveBeenCalled();
    expect(await inTab(runTask, () => window.showWarningMessage('sure?', { modal: true, detail: 'd' }, 'Yes', 'No'))).toBe('Yes');
    expect(runTask).toHaveBeenCalledWith({ kind: 'ask', level: 'warning', message: 'sure?', detail: 'd', modal: true, buttons: ['Yes', 'No'] });
    expect(await inTab(async () => null, () => window.showErrorMessage('m', 'Retry'))).toBeUndefined();
  });
  it('opens a link and copies in the tab, and tells when it did not', async () => {
    const runTask = vi.fn<PanelScope['runTask']>(async () => 'done');
    expect(await inTab(runTask, () => env.openExternal(Uri.parse('https://example.com/a?b=c#d')))).toBe(true);
    await inTab(runTask, () => env.clipboard.writeText('x'));
    expect(runTask.mock.calls.map(([task]) => task)).toEqual([{ kind: 'openExternal', url: 'https://example.com/a?b=c#d' }, { kind: 'copy', text: 'x' }]);
    expect(await inTab(async () => null, () => env.openExternal(Uri.parse('https://example.com')))).toBe(false);
    await expect(inTab(async () => null, () => env.clipboard.writeText('x'))).rejects.toThrow(text('notCopied', 'ko'));
  });
  it('logs a message that belongs to no tab', async () => {
    await window.showErrorMessage('lost');
    expect(host.log).toHaveBeenCalledWith(expect.stringContaining('lost'));
  });
  it('translates extension strings for the current language', () => {
    expect(l10n.t('flowInstallRun')).toBe('설치');
    setLanguage('en-US');
    expect(env.language).toBe('en-US');
    // VS Code hands the id back for English too; utils/l10n.ts fills it in.
    expect(l10n.t('flowInstallRun')).toBe('flowInstallRun');
  });
  it('fills in arguments and leaves an unknown id alone', () => {
    setLanguage('ko');
    expect(l10n.t('branchDeleted', 'topic')).toContain('topic');
    expect(l10n.t('no such id')).toBe('no such id');
  });
  it('has every plugin string in every language', () => {
    expect(Object.keys(STRINGS.ko).sort()).toEqual(Object.keys(STRINGS.en).sort());
    expect(Object.keys(STRINGS.zh).sort()).toEqual(Object.keys(STRINGS.en).sort());
    expect(text('workspaceNotSupported', 'zh-CN')).toBe(STRINGS.zh.workspaceNotSupported);
    expect(text('workspaceNotSupported', 'fr')).toBe(STRINGS.en.workspaceNotSupported);
  });
});
