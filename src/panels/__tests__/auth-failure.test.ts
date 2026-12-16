import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', () => ({ l10n: { t: (key: string) => key }, window: {}, commands: {} }));
vi.mock('../../utils/l10n', () => ({ t: (key: string) => key }));

import { authFailureText, remoteOfFailedOp } from '../auth-failure';
import type { WebviewMessage } from '../../utils/message-bus';
import type { BranchInfo, RemoteInfo } from '../../git/types';

const git = (branches: Partial<BranchInfo>[], remotes: string[]) => ({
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

  it("falls back to the current branch's upstream remote, even one with a slash", async () => {
    const g = git([{ name: 'main', current: true, remote: false, upstream: 'my/fork/main' }], ['origin', 'my/fork']);
    expect(await remoteOfFailedOp(g, fetchMsg())).toBe('my/fork');
  });

  it('falls back to origin without an upstream or when reading refs fails', async () => {
    expect(await remoteOfFailedOp(git([{ name: 'main', current: true, remote: false }], ['origin']), fetchMsg())).toBe('origin');
    const failing = { branches: vi.fn(async () => { throw new Error('x'); }), remotes: vi.fn(async () => []) };
    expect(await remoteOfFailedOp(failing, fetchMsg())).toBe('origin');
  });
});

describe('authFailureText', () => {
  it('picks the hint for the transport', () => {
    expect(authFailureText('git@github.com:a/b.git')).toEqual({ message: 'authFailedSsh', hint: 'authHintSsh' });
    expect(authFailureText('https://github.com/a/b.git')).toEqual({ message: 'authFailedHttps', hint: 'authHintHttps' });
    expect(authFailureText('')).toEqual({ message: 'authRequired', hint: '' });
  });
});
