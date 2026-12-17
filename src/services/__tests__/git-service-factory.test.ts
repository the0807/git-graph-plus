import { describe, it, expect, vi, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ timeoutSeconds: 30 }));

vi.mock('vscode', () => ({
  workspace: { getConfiguration: () => ({ get: () => h.timeoutSeconds }) },
}));
vi.mock('../vscode-git-bridge', () => ({ triggerVSCodeGitAuth: vi.fn(async () => false) }));

import { GitService } from '../../git/git-service';
import { createGitService, setBuiltinGitEnv } from '../git-service-factory';

describe('createGitService', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('sets up the timeout and the credential prompt, and the built-in env once known', () => {
    const env = vi.spyOn(GitService.prototype, 'setExtraEnv');
    const timeout = vi.spyOn(GitService.prototype, 'setDefaultTimeout');
    const auth = vi.spyOn(GitService.prototype, 'setAuthRetryHandler');

    createGitService('/repo');
    expect(env).not.toHaveBeenCalled();
    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(auth).toHaveBeenCalledTimes(1);

    setBuiltinGitEnv({ GIT_ASKPASS: '/askpass' });
    createGitService('/repo');
    expect(env).toHaveBeenCalledWith({ GIT_ASKPASS: '/askpass' });
  });
});
