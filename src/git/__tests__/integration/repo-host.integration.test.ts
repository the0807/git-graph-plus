import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readdirSync, realpathSync } from 'fs';
import { tmpdir } from 'os';
import { join, posix } from 'path';
import { GitService } from '../../git-service';
import { localRepoHost } from '../../local-repo-host';
import type { RepoHost } from '../../repo-host';
import { commit as commitIn, createTempRepo, runGit, writeFile, type TempRepo } from './helpers';

const VIRTUAL = '/virtual/repo';

/**
 * A host whose repository is at a path that doesn't exist on this machine, as
 * a remote one's doesn't. Code that reads files itself, or builds a path with
 * this machine's rules, finds nothing there.
 */
function virtualHost(realRoot: string): RepoHost {
  const real = (p: string) => {
    if (p !== VIRTUAL && !p.startsWith(VIRTUAL + '/')) throw new Error(`not a path of this host: ${p}`);
    return join(realRoot, ...p.slice(VIRTUAL.length).split('/'));
  };
  const virtual = (p: string) => VIRTUAL + p.slice(realRoot.length).split('\\').join('/');
  return {
    id: 'virtual',
    ignoresCase: false,
    home: '/virtual',
    path: posix,
    runGit: (args, run) => localRepoHost.runGit(args, {
      ...run,
      cwd: real(run.cwd),
      env: run.env && Object.fromEntries(Object.entries(run.env).map(([k, v]) => [k, v.startsWith(VIRTUAL) ? real(v).split('\\').join('/') : v])),
    }),
    gitVersion: () => localRepoHost.gitVersion(),
    gitDirs: async repo => {
      const { gitDir, commonDir } = await localRepoHost.gitDirs(real(repo));
      return { gitDir: virtual(gitDir), commonDir: virtual(commonDir) };
    },
    exists: p => localRepoHost.exists(real(p)),
    stat: p => localRepoHost.stat(real(p)),
    lstat: p => localRepoHost.lstat(real(p)),
    readFile: p => localRepoHost.readFile(real(p)),
    readLink: p => localRepoHost.readLink(real(p)),
    writeFile: (p, text) => localRepoHost.writeFile(real(p), text),
    appendFile: (p, text) => localRepoHost.appendFile(real(p), text),
    removeFile: p => localRepoHost.removeFile(real(p)),
    realPath: async p => virtual(await localRepoHost.realPath(real(p))),
    makeDir: p => localRepoHost.makeDir(real(p)),
    gitFolders: async (p, options) => (await localRepoHost.gitFolders(real(p), options)).map(virtual),
  };
}

describe('GitService on a host that is not this machine', () => {
  let repo: TempRepo;
  let root: string;
  let git: GitService;

  const run = (...args: string[]) => runGit(root, args).trim();
  const tryRun = (...args: string[]) => { try { run(...args); } catch { /* stops at a conflict on purpose */ } };
  const commit = (file: string, text: string, message: string) => commitIn(root, message, { [file]: text });

  beforeEach(() => {
    repo = createTempRepo();
    root = realpathSync(repo.path);
    commit('a.txt', 'one\n', 'first');
    git = new GitService(VIRTUAL, virtualHost(root));
  });
  afterEach(() => repo.cleanup());

  it('reads a merge conflict', async () => {
    run('checkout', '-qb', 'other');
    commit('a.txt', 'other\n', 'other');
    run('checkout', '-q', 'main');
    commit('a.txt', 'main\n', 'main');
    tryRun('merge', 'other');
    expect(await git.getOperationState()).toEqual({ type: 'merge' });
    expect(await git.getConflictFiles()).toEqual(['a.txt']);
  });

  it('sees a rebase in progress', async () => {
    run('checkout', '-qb', 'topic');
    commit('a.txt', 'topic\n', 'topic');
    run('checkout', '-q', 'main');
    commit('a.txt', 'main\n', 'main');
    tryRun('rebase', 'main', 'topic');
    expect(await git.getOperationState()).toEqual({ type: 'rebase' });
  });

  it('reports a cherry-pick sequence stopped between commits', async () => {
    run('checkout', '-qb', 'topic');
    const first = commit('a.txt', 'topic\n', 'conflicts');
    const second = commit('b.txt', 'b\n', 'applies');
    run('checkout', '-q', 'main');
    commit('a.txt', 'main\n', 'main');
    tryRun('cherry-pick', first, second);
    writeFile(root, 'a.txt', 'resolved\n');
    run('commit', '-qam', 'resolved outside --continue');
    expect(await git.getOperationState()).toEqual({ type: 'cherry-pick', betweenCommits: true });
  });

  it('marks commits in the bisect\'s own terms', async () => {
    commit('a.txt', 'two\n', 'second');
    run('bisect', 'start', '--term-old=old', '--term-new=new');
    expect(await git.bisectStatus()).toEqual({ phase: 'waiting' });
    await git.bisectBad();
    expect(run('for-each-ref', '--format=%(refname)', 'refs/bisect/')).toBe('refs/bisect/new');
  });

  it('runs an interactive rebase and removes its todo file', async () => {
    const base = run('rev-parse', 'HEAD');
    const dropped = commit('b.txt', 'b\n', 'dropped');
    const kept = commit('c.txt', 'c\n', 'kept');
    await git.interactiveRebase(base, [{ action: 'drop', hash: dropped, subject: 'dropped' }, { action: 'pick', hash: kept, subject: 'kept' }]);
    expect(run('log', '--format=%s')).toBe('kept\nfirst');
    expect(readdirSync(join(root, '.git')).filter(f => f.startsWith('ghg-rebase-todo-'))).toEqual([]);
  });

  it('writes the commit-graph file, then finds it fresh', async () => {
    expect(await git.ensureCommitGraph()).toBe('written');
    expect(await git.ensureCommitGraph()).toBe('up-to-date');
  });

  it('reads the working copy side of a diff', async () => {
    writeFile(root, 'a.txt', 'edited\n');
    const [diff] = await git.diffCommitToWorking(run('rev-parse', 'HEAD'), ['a.txt']);
    expect(diff.content?.newText).toBe('edited\n');
  });
});

describe('localRepoHost', () => {
  it('lets a command override the fixed git environment, but not the session', async () => {
    const env = await localRepoHost.runGit(
      ['-c', 'alias.e=!env', 'e'],
      {
        cwd: process.cwd(), timeoutMs: 20_000, fallbackEncoding: null,
        extraEnv: { GIT_TERMINAL_PROMPT: '1', GGP_A: '1' }, env: { GIT_EDITOR: 'x' },
      },
    );
    const lines = env.split(/\r?\n/);
    expect(lines).toEqual(expect.arrayContaining(['GIT_TERMINAL_PROMPT=0', 'GGP_A=1', 'GIT_EDITOR=x']));
  });

  it('answers null for what does not exist', async () => {
    const missing = join(tmpdir(), 'ggp-does-not-exist');
    expect(await localRepoHost.stat(missing)).toBeNull();
    expect(await localRepoHost.lstat(missing)).toBeNull();
    expect(await localRepoHost.exists(missing)).toBe(false);
  });
});
