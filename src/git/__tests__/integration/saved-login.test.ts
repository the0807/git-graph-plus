import { chmodSync, existsSync, writeFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitService } from '../../git-service';
import { createTempRepo, runGit, type TempRepo } from './helpers';

describe('savedLogin', () => {
  let repo: TempRepo;
  let git: GitService;
  beforeEach(() => { repo = createTempRepo(); git = new GitService(repo.path); });
  afterEach(() => repo.cleanup());

  it('gives what the credential helper keeps for the host', async () => {
    runGit(repo.path, ['config', '--add', 'credential.helper', '']);
    runGit(repo.path, ['config', '--add', 'credential.helper', '!f() { if [ "$1" = get ]; then echo username=ann; echo password=p=w; fi; }; f']);
    expect(await git.savedLogin('https://git.example.com/o/r')).toEqual({ username: 'ann', password: 'p=w' });
  });

  it('never asks the user: without a saved login there is none', async () => {
    runGit(repo.path, ['config', 'credential.helper', '']);
    const asked = join(repo.path, 'asked');
    const askpass = join(repo.path, 'askpass.sh');
    writeFileSync(askpass, `#!/bin/sh\ntouch '${asked}'\necho typed\n`);
    chmodSync(askpass, 0o755);
    git.setExtraEnv({ GIT_ASKPASS: askpass, SSH_ASKPASS: askpass });
    runGit(repo.path, ['config', 'core.askPass', askpass]);
    expect(await git.savedLogin('https://git.example.com/o/r')).toBeNull();
    expect(existsSync(asked)).toBe(false);
  });

  it('refuses a URL that would add lines to the request', async () => {
    await expect(git.savedLogin('https://a.example\nhost=b.example')).rejects.toThrow();
  });
});
