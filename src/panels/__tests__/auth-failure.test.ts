import { describe, it, expect, vi } from 'vitest';

const W = vi.hoisted(() => ({
  terminals: [] as unknown[],
  createTerminal: vi.fn(),
  showErrorMessage: vi.fn(async (): Promise<string | undefined> => undefined),
  showInformationMessage: vi.fn(),
  writeText: vi.fn(async (_text: string) => {}),
  settings: {} as Record<string, unknown>,
}));
vi.mock('vscode', () => ({ l10n: { t: (key: string) => key }, window: W, commands: {}, workspace: { getConfiguration: () => ({ get: (key: string, fallback?: unknown) => W.settings[key] ?? fallback }) }, env: { clipboard: { writeText: W.writeText } } }));
vi.mock('../../utils/l10n', () => ({ t: (key: string) => key }));

import { authFailureText, remoteOfFailedOp, showAuthFailure } from '../auth-failure';
import { GitError } from '../../git/git-service';
import { setHostActions } from '../../host/host-actions';
import { vscodeHostActions } from '../../host/vscode-host-actions';
import type { WebviewMessage } from '../../utils/message-bus';
import type { BranchInfo, LocalBranch, RemoteInfo } from '../../git/types';

setHostActions(vscodeHostActions);

const git = (branches: Partial<LocalBranch>[], remotes: string[]) => ({
  branches: vi.fn(async () => branches as BranchInfo[]),
  remotes: vi.fn(async () => remotes.map(name => ({ name }) as RemoteInfo)),
});
const fetchMsg = (remote?: string) => ({ type: 'fetch', payload: remote ? { remote } : {} }) as unknown as WebviewMessage;

describe('remoteOfFailedOp', () => {
  it('uses the remote the message named', async () => {
    const g = git([], []);
    expect(await remoteOfFailedOp(g, fetchMsg('upstream'))).toBe('upstream');
    expect(g.branches).not.toHaveBeenCalled();
  });

  it('takes the branch a push names over the current one', async () => {
    const g = git([{ name: 'main', current: true, upstream: 'origin/main' }, { name: 'feat', upstream: 'fork/feat' }], ['origin', 'fork']);
    expect(await remoteOfFailedOp(g, { type: 'push', payload: { branch: 'feat' } })).toBe('fork');
    expect(await remoteOfFailedOp(g, { type: 'push', payload: {} })).toBe('origin');
    expect(await remoteOfFailedOp(g, { type: 'pull', payload: { worktreeBranch: 'feat' } })).toBe('fork');
  });

  it("falls back to the current branch's upstream remote, even one with a slash", async () => {
    const g = git([{ name: 'main', current: true, upstream: 'my/fork/main' }], ['origin', 'my/fork']);
    expect(await remoteOfFailedOp(g, fetchMsg())).toBe('my/fork');
  });

  it("uses the branch's push remote for a push only", async () => {
    const g = git([{ name: 'main', current: true, upstream: 'origin/main', pushRemote: 'fork' }], ['origin', 'fork']);
    expect(await remoteOfFailedOp(g, { type: 'push', payload: {} })).toBe('fork');
    expect(await remoteOfFailedOp(g, fetchMsg())).toBe('origin');
  });

  it('falls back to the only remote when there is no origin', async () => {
    expect(await remoteOfFailedOp(git([{ name: 'main', current: true }], ['company']), fetchMsg())).toBe('company');
  });

  it('falls back to origin without an upstream or when reading refs fails', async () => {
    expect(await remoteOfFailedOp(git([{ name: 'main', current: true }], ['origin']), fetchMsg())).toBe('origin');
    const failing = { branches: vi.fn(async () => { throw new Error('x'); }), remotes: vi.fn(async () => []) };
    expect(await remoteOfFailedOp(failing, fetchMsg())).toBe('origin');
  });
});

describe('authFailureText', () => {
  it('picks the hint for the transport', () => {
    expect(authFailureText('git@github.com:a/b.git')).toEqual({ message: 'authFailedSsh', hint: 'authHintSsh', command: 'ssh-add ~/.ssh/id_ed25519' });
    expect(authFailureText('https://github.com/a/b.git')).toEqual({ message: 'authFailedHttps', hint: 'authHintHttps', command: 'gh auth login' });
    expect(authFailureText('')).toEqual({ message: 'authRequired', hint: '' });
  });

  it("names the forge's own command for GitHub and GitLab only", () => {
    for (const url of ['https://bitbucket.org/a/b.git', 'https://git.corp.com/a/b.git', 'https://git.corp.com/b.git']) {
      expect(authFailureText(url), url).toEqual({ message: 'authFailedHttps', hint: 'authHintHttpsToken' });
    }
    expect(authFailureText('https://git.corp.com/a/b.git', { 'git.corp.com': 'github' }))
      .toEqual({ message: 'authFailedHttps', hint: 'authHintHttps', command: 'gh auth login --hostname git.corp.com' });
    for (const [url, host] of [['https://gitlab.com/a/b.git', 'gitlab.com'], ['https://git.corp.com/a/b.git', 'git.corp.com']]) {
      expect(authFailureText(url, { 'git.corp.com': 'gitlab' }), url)
        .toEqual({ message: 'authFailedHttps', hint: 'authHintHttps', command: `glab auth login --hostname ${host}` });
    }
  });
});

describe('showAuthFailure', () => {
  it("opens the terminal already in the repository instead of a new one each time", async () => {
    const show = vi.fn();
    W.terminals = [{ name: 'Git Graph+', exitStatus: undefined, creationOptions: { cwd: '/repo' }, show }];
    W.showErrorMessage.mockResolvedValueOnce('openTerminal');
    const g = { ...git([], ['origin']), getRemoteUrl: vi.fn(async () => 'git@github.com:a/b.git') };
    await showAuthFailure(g, '/repo', vi.fn(), new GitError('Permission denied (publickey).', 128, ['fetch']), fetchMsg('origin'));
    expect(show).toHaveBeenCalledTimes(1);
    expect(W.createTerminal).not.toHaveBeenCalled();
  });

  it('offers the command itself where no terminal can be opened', async () => {
    setHostActions({ ...vscodeHostActions, runInTerminal: null });
    try {
      for (const [url, command] of [['https://github.com/a/b.git', 'gh auth login'], ['git@github.com:a/b.git', 'ssh-add ~/.ssh/id_ed25519']]) {
        W.showErrorMessage.mockClear();
        W.showErrorMessage.mockResolvedValueOnce('copyCommand');
        const g = { ...git([], ['origin']), getRemoteUrl: vi.fn(async () => url) };
        await showAuthFailure(g, '/repo', vi.fn(), new GitError('denied', 128, ['fetch']), fetchMsg('origin'));
        expect(W.showErrorMessage).toHaveBeenCalledWith(expect.any(String), 'copyCommand', 'showError');
        expect(W.writeText).toHaveBeenLastCalledWith(command);
      }
      // No command is known for this transport.
      W.showErrorMessage.mockClear();
      await showAuthFailure({ ...git([], ['origin']), getRemoteUrl: vi.fn(async () => '') }, '/repo', vi.fn(), new GitError('denied', 128, ['fetch']), fetchMsg('origin'));
      expect(W.showErrorMessage).toHaveBeenCalledWith('authRequired', 'showError');
    } finally {
      setHostActions(vscodeHostActions);
    }
  });

  it('reads which hosts run GitHub from the settings', async () => {
    W.settings = { repoLinkHosts: { 'git.corp.com': 'github' } };
    setHostActions({ ...vscodeHostActions, runInTerminal: null });
    try {
      W.showErrorMessage.mockResolvedValueOnce('copyCommand');
      const g = { ...git([], ['origin']), getRemoteUrl: vi.fn(async () => 'https://git.corp.com/a/b.git') };
      await showAuthFailure(g, '/repo', vi.fn(), new GitError('denied', 128, ['fetch']), fetchMsg('origin'));
      expect(W.writeText).toHaveBeenLastCalledWith('gh auth login --hostname git.corp.com');
    } finally {
      W.settings = {};
      setHostActions(vscodeHostActions);
    }
  });

  it("passes no detail, which VS Code shows only in a modal, and gives git's output on request", async () => {
    W.showErrorMessage.mockClear();
    W.showErrorMessage.mockResolvedValueOnce('showError');
    const g = { ...git([], ['origin']), getRemoteUrl: vi.fn(async () => 'git@github.com:a/b.git') };
    await showAuthFailure(g, '/repo', vi.fn(), new GitError('Permission denied (publickey).', 128, ['fetch']), fetchMsg('origin'));
    expect(W.showErrorMessage.mock.calls).toEqual([
      ['authFailedSsh\n→ authHintSsh', 'openTerminal', 'showError'],
      ['Permission denied (publickey).'],
    ]);
  });
});
