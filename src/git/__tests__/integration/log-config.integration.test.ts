import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, runGit } from './helpers';

function hasSshKeygen(): boolean {
  try {
    execFileSync('ssh-keygen', ['-?'], { stdio: 'ignore' });
    return true;
  } catch (err) {
    // `ssh-keygen -?` prints usage and exits non-zero; only a missing binary throws ENOENT.
    return (err as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

// The user's log config must not change what `git log --format` prints.
describe.skipIf(!hasSshKeygen())('GitService integration — log under user log config', () => {
  let repo: TempRepo;
  let svc: GitService;
  let signed: string;
  let base: string;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    base = commit(repo.path, 'base', { 'a.txt': '1\n' });
    const key = join(repo.path, '.git', 'test-key');
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key], { stdio: 'ignore' });
    runGit(repo.path, ['config', 'gpg.format', 'ssh']);
    runGit(repo.path, ['config', 'user.signingkey', `${key}.pub`]);
    runGit(repo.path, ['commit', '--allow-empty', '-S', '-m', 'signed']);
    signed = runGit(repo.path, ['rev-parse', 'HEAD']).trim();
    const allowed = join(repo.path, '.git', 'allowed-signers');
    writeFileSync(allowed, `test@example.com ${readFileSync(`${key}.pub`, 'utf-8')}`);
    runGit(repo.path, ['config', 'gpg.ssh.allowedSignersFile', allowed]);
    runGit(repo.path, ['config', 'log.showSignature', 'true']);
  });
  afterEach(() => repo.cleanup());

  it('reads the log without signature text under log.showSignature', async () => {
    const commits = await svc.log();
    expect(commits.map(c => c.hash)).toEqual([signed, base]);
    expect(commits[0].parents).toEqual([base]);
  });

  it('still reports the signature when asked for it', async () => {
    expect(await svc.getSignatureStatuses([signed])).toEqual({ [signed]: 'good' });
  });

  it('tells a changed commit from one whose signature could not be checked', async () => {
    const file = join(repo.path, '.git', 'changed-commit');
    writeFileSync(file, runGit(repo.path, ['cat-file', 'commit', signed]).replace(/signed\n?$/, 'changed\n'));
    const changed = runGit(repo.path, ['hash-object', '-t', 'commit', '-w', file]).trim();
    expect(await svc.getSignatureStatuses([signed, changed])).toEqual({ [signed]: 'good', [changed]: 'bad' });
    expect((await svc.getCommitSignature(changed)).status).toBe('bad');

    runGit(repo.path, ['config', 'gpg.ssh.program', join(repo.path, 'no-ssh-keygen')]);
    expect(await svc.getSignatureStatuses([signed])).toEqual({ [signed]: 'unverified' });
    expect((await svc.getCommitSignature(signed)).status).toBe('unverified');
  });
});
