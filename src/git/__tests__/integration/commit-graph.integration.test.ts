import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, statSync, writeFileSync, chmodSync, mkdtempSync, rmSync, utimesSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { GitService } from '../../git-service';
import type { RepoHost } from '../../repo-host';
import { getGitBinaryPath, setGitBinaryPath } from '../../git-binary';
import { TempRepo, commit, createTempRepo, runGit } from './helpers';

describe('GitService.ensureCommitGraph', () => {
  let repo: TempRepo;
  let svc: GitService;
  const graphFile = () => join(repo.path, '.git', 'objects', 'info', 'commit-graph');
  // helpers.ts pinned git to an absolute path; a test that swaps in a fake
  // binary puts that back, not a bare 'git' that is slow to spawn.
  const pinnedGit = getGitBinaryPath();

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'one', { 'a.txt': '1\n' });
    commit(repo.path, 'two', { 'a.txt': '2\n' });
  });
  afterEach(() => {
    setGitBinaryPath(pinnedGit);
    repo.cleanup();
  });

  it('writes the commit-graph file when there is none', async () => {
    expect(existsSync(graphFile())).toBe(false);
    expect(await svc.ensureCommitGraph()).toBe('written');
    expect(existsSync(graphFile())).toBe(true);
    // git accepts what was written.
    runGit(repo.path, ['commit-graph', 'verify']);
  });

  it('leaves a fresh file alone and rewrites one older than the max age', async () => {
    await svc.ensureCommitGraph();
    expect(await svc.ensureCommitGraph()).toBe('up-to-date');

    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    utimesSync(graphFile(), old, old);
    expect(await svc.ensureCommitGraph()).toBe('written');
    expect(statSync(graphFile()).mtimeMs).toBeGreaterThan(old.getTime());
  });

  it('writes on each of two machines that have the repository at the same path', async () => {
    const otherHost = Object.create(svc.repoHost, { id: { value: 'ssh:other' } }) as RepoHost;
    const other = new GitService(repo.path, otherHost);
    const writes: GitService[] = [];
    for (const s of [svc, other]) {
      const target = s as unknown as { exec: (args: string[], ...rest: unknown[]) => Promise<string> };
      const exec = target.exec.bind(s);
      target.exec = (args, ...rest) => { if (args[0] === 'commit-graph') writes.push(s); return exec(args, ...rest); };
    }
    // Both share one folder here, so a file the first has just written must not
    // look up to date to the second.
    await Promise.all([svc.ensureCommitGraph(-Infinity), other.ensureCommitGraph(-Infinity)]);
    expect(new Set(writes).size).toBe(2);
  });

  it('collapses concurrent calls into one write', async () => {
    const other = new GitService(repo.path);
    const ran: string[][] = [];
    for (const s of [svc, other]) {
      const host = s as unknown as { exec: (args: string[], ...rest: unknown[]) => Promise<string> };
      const exec = host.exec.bind(s);
      host.exec = (args, ...rest) => { ran.push(args); return exec(args, ...rest); };
    }
    const [a, b] = await Promise.all([svc.ensureCommitGraph(), other.ensureCommitGraph()]);
    expect(a).toBe('written');
    expect(b).toBe('written');
    const writes = ran.filter(args => args[0] === 'commit-graph' && args[1] === 'write');
    expect(writes).toHaveLength(1);
  });

  it('respects core.commitGraph=false and gc.writeCommitGraph=false', async () => {
    runGit(repo.path, ['config', 'gc.writeCommitGraph', 'no']);
    expect(await svc.ensureCommitGraph()).toBe('disabled-by-config');
    runGit(repo.path, ['config', '--unset', 'gc.writeCommitGraph']);
    runGit(repo.path, ['config', 'core.commitGraph', 'false']);
    expect(await svc.ensureCommitGraph()).toBe('disabled-by-config');
    expect(existsSync(graphFile())).toBe(false);
  });

  it('skips shallow clones', async () => {
    const tip = runGit(repo.path, ['rev-parse', 'HEAD']).trim();
    writeFileSync(join(repo.path, '.git', 'shallow'), `${tip}\n`);
    expect(await svc.ensureCommitGraph()).toBe('shallow');
    expect(existsSync(graphFile())).toBe(false);
  });

  it('does not touch a split chain someone else maintains', async () => {
    runGit(repo.path, ['commit-graph', 'write', '--reachable', '--split']);
    expect(await svc.ensureCommitGraph()).toBe('managed-chain');
    expect(existsSync(graphFile())).toBe(false);
  });

  // The git of a server isn't this machine's `git.path`.
  it.skipIf(process.platform === 'win32' || process.env.GGP_TEST_HOST === 'ssh')('does nothing with git older than 2.37.2', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ggp-oldgit-'));
    const fake = join(dir, 'git');
    writeFileSync(fake, '#!/bin/sh\necho "git version 2.37.1"\n');
    chmodSync(fake, 0o755);
    try {
      setGitBinaryPath(fake);
      expect(await svc.ensureCommitGraph()).toBe('old-git');
      expect(existsSync(graphFile())).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
