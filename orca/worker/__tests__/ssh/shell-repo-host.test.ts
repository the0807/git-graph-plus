import { execFileSync } from 'child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitError } from '../../../../src/git/git-error';
import { localRepoHost } from '../../../../src/git/local-repo-host';
import type { RepoHost, RepoGitRun } from '../../../../src/git/repo-host';
import { ShellPool } from '../../ssh/shell-pool';
import { connectShellHost, NoGitOnServerError, UnsupportedServerError } from '../../ssh/shell-repo-host';
import { connectHost } from '../../vscode';
import { localSh } from './test-shell';

// A real sh on this machine stands for the server, so the local host tells
// what is right. Its paths are POSIX ones, which Windows' aren't.
const sh = process.platform === 'win32' ? null : localSh();

describe.skipIf(!sh)('SSH repository host', () => {
  let pool: ShellPool;
  let host: RepoHost;
  let dir: string;
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
  const run = (args: string[], options: Partial<RepoGitRun> = {}): [string[], RepoGitRun] => [args, { cwd: join(dir, 'repo'), timeoutMs: 10_000, fallbackEncoding: null, ...options }];

  beforeAll(async () => {
    connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log: () => {} });
    pool = new ShellPool(sh!, []);
    host = await connectShellHost('ssh:t1', pool);
  });
  afterAll(() => pool.dispose());
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "ggp host's ")));
    git(dir, 'init', '-q', '-b', 'main', 'repo');
    writeFileSync(join(dir, 'repo', 'a.txt'), 'one\n');
    git(join(dir, 'repo'), 'add', '.');
    git(join(dir, 'repo'), 'commit', '-qm', 'first');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('describes the server', async () => {
    expect(host.id).toBe('ssh:t1');
    expect(host.home).toBe(process.env.HOME);
    expect(host.ignoresCase).toBe(process.platform === 'darwin');
    expect(await host.gitVersion()).toEqual(await localRepoHost.gitVersion());
  });

  it('reads files as the local host does', async () => {
    const at = (name: string) => join(dir, name);
    writeFileSync(at('bytes'), Buffer.from([0, 255, 10, 13, 10]));
    writeFileSync(at('new\nline $(x)'), 'text');
    writeFileSync(at('secret'), 'x');
    chmodSync(at('secret'), 0);
    symlinkSync('bytes', at('link'));
    symlinkSync('gone\n', at('dead link'));
    symlinkSync('repo', at('repo-link'));
    const names = ['bytes', 'new\nline $(x)', 'link', 'dead link', 'repo', 'missing', 'secret', 'bytes/x'];
    await Promise.all(names.map(async name => {
      const path = at(name);
      const seconds = (info: Awaited<ReturnType<RepoHost['stat']>>) => info && { ...info, mtimeMs: Math.floor(info.mtimeMs / 1000) };
      expect(await host.exists(path), `exists ${name}`).toBe(await localRepoHost.exists(path));
      expect(seconds(await host.stat(path)), `stat ${name}`).toEqual(seconds(await localRepoHost.stat(path)));
      expect(seconds(await host.lstat(path)), `lstat ${name}`).toEqual(seconds(await localRepoHost.lstat(path)));
      const both = async (read: (from: RepoHost) => Promise<unknown>) => {
        const [remote, local] = await Promise.all([host, localRepoHost].map(from => read(from).catch(() => 'failed')));
        expect(remote, name).toEqual(local);
      };
      await both(from => from.readFile(path));
      await both(from => from.readLink(path));
    }));
    expect(await host.realPath(at('repo-link/.git'))).toBe(at('repo/.git'));
    expect(await host.realPath(at('repo-link'))).toBe(at('repo'));
    await expect(host.realPath(at('missing'))).rejects.toThrow();
  });

  it('asks for files that are wanted together at once', async () => {
    const spy = vi.spyOn(pool, 'run');
    await Promise.all(Array.from({ length: 20 }, (_, i) => host.exists(join(dir, String(i)))));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('writes, makes folders and removes', async () => {
    const path = join(dir, "it's $(x)");
    await host.makeDir(join(path, 'b'));
    await host.writeFile(join(path, 'b', 'f'), 'a "b" $(c)\n한글');
    expect(readFileSync(join(path, 'b', 'f'), 'utf8')).toBe('a "b" $(c)\n한글');
    await host.appendFile(join(path, 'b', 'f'), 'more\n');
    expect(readFileSync(join(path, 'b', 'f'), 'utf8')).toBe('a "b" $(c)\n한글more\n');
    await host.removeFile(join(path, 'b', 'f'));
    expect(await host.exists(join(path, 'b', 'f'))).toBe(false);
    await expect(host.removeFile(join(path, 'b', 'f'))).rejects.toThrow();
    await expect(host.writeFile(join(dir, 'no', 'f'), '')).rejects.toThrow();
  });

  it('finds the gitdirs of a repository, a linked worktree and a submodule', async () => {
    const repo = join(dir, 'repo');
    git(repo, 'worktree', 'add', '-q', '../linked');
    git(repo, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', repo, 'sub');
    for (const path of [repo, join(dir, 'linked'), join(repo, 'sub'), join(dir, 'missing')]) {
      const [remote, local] = await Promise.all([host.gitDirs(path), localRepoHost.gitDirs(path)]);
      expect(remote).toEqual(local);
    }
  });

  it('remembers the gitdirs for a while, but not that there are none', async () => {
    const repo = join(dir, 'repo'), later = join(dir, 'later');
    await Promise.all([host.gitDirs(repo), host.gitDirs(later)]);
    const asked = vi.spyOn(pool, 'run');
    git(repo, 'worktree', 'add', '-q', '../later');
    expect(await host.gitDirs(repo)).toEqual(await localRepoHost.gitDirs(repo));
    expect(asked).not.toHaveBeenCalled();
    expect(await host.gitDirs(later)).toEqual(await localRepoHost.gitDirs(later));
    expect(asked).toHaveBeenCalledTimes(1);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    await host.gitDirs(repo);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('finds folders with a .git, but not inside one, nor in heavy or hidden folders', async () => {
    for (const path of ['a/b/deep', 'a/node_modules/dep', '.hidden/x', 'repo/inner', 'a/b/c/too/deep', 'new\nline']) mkdirSync(join(dir, path, '.git'), { recursive: true });
    mkdirSync(join(dir, 'worktree'));
    writeFileSync(join(dir, 'worktree', '.git'), 'gitdir: elsewhere');
    symlinkSync('repo', join(dir, 'repo-link'));
    const options = { maxDepth: 3, skip: new Set(['node_modules']) };
    const expected = ['a/b/deep', 'new\nline', 'repo', 'worktree'].map(path => join(dir, path));
    expect((await localRepoHost.gitFolders(dir, options)).sort()).toEqual(expected);
    expect((await host.gitFolders(dir, options)).sort()).toEqual(expected);
    expect(await host.gitFolders(join(dir, 'missing'), options)).toEqual([]);
  });

  it('runs git as the local host does', async () => {
    const calls: [string[], Partial<RepoGitRun>?][] = [
      [['log', '--format=%H %s']],
      [['cat-file', '--batch-check'], { stdin: 'HEAD\nnope\n' }],
      [['show', 'HEAD:a.txt'], { decode: 'base64' }],
      [['log', '--format=$(id) `id` \'%s\'']],
      [['rev-parse', '--verify', 'nope']],
      [['status', '--porcelain', '--', 'x y', '*']],
    ];
    for (const [args, options] of calls) {
      const [remote, local] = await Promise.all([host, localRepoHost].map(on => on.runGit(...run(args, options)).catch((err: unknown) => err)));
      if (local instanceof GitError) expect(remote).toMatchObject({ stderr: local.stderr, exitCode: local.exitCode, args, stdout: local.stdout });
      else expect(remote).toBe(local);
    }
  });

  it("sends the pinned and the given variables, not this machine's", async () => {
    // The shell that stands for the server started before this.
    vi.stubEnv('SECRET_OF_THIS_MACHINE', 'x');
    const out = await host.runGit(...run(['-c', 'alias.vars=!env', 'vars'], { env: { GIVEN: "it's $(x)", LC_ALL: 'POSIX' }, extraEnv: { ASKPASS_HERE: 'x' } }));
    expect(out).toContain("GIVEN=it's $(x)\n");
    expect(out).toContain('GIT_OPTIONAL_LOCKS=0\n');
    expect(out).toContain('LC_ALL=POSIX\n');
    expect(out).not.toMatch(/SECRET_OF_THIS_MACHINE|ASKPASS_HERE/);
  });

  it('fails as the local host does on a timeout or too much output', async () => {
    const slow = run(['-c', 'alias.slow=!sleep 5', 'slow'], { timeoutMs: 300 });
    const large = run(['log'], { maxBufferBytes: 10 });
    for (const [args, options] of [slow, large]) {
      const [remote, local] = await Promise.all([host, localRepoHost].map(on => on.runGit(args, options).catch((err: unknown) => err)));
      expect(local).toBeInstanceOf(GitError);
      expect(remote).toMatchObject({ stderr: (local as GitError).stderr, exitCode: null });
    }
  });

  it('says that the result is unknown when the connection drops', async () => {
    const own = new ShellPool(sh!, [], { max: 1 });
    const other = await connectShellHost('ssh:t2', own);
    // The parent of git's own shell is git, and its parent the connection.
    const error = await other.runGit(...run(['-c', 'alias.cut=!kill -9 $(ps -o ppid= -p $PPID); sleep 1', 'cut'])).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(GitError);
    expect(error).toMatchObject({ exitCode: null, stderr: expect.stringMatching(/connection.*lost/i) as string });
    own.dispose();
  });

  it('refuses a server without git, and one that is not a Unix', async () => {
    const connect = async (setup: string) => {
      const own = new ShellPool(sh!, ['-c', `${setup}; exec ${sh}`]);
      try { return await connectShellHost('ssh:t3', own); } finally { own.dispose(); }
    };
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'git'), '#!/bin/sh\nexit 127\n');
    writeFileSync(join(bin, 'uname'), '#!/bin/sh\necho MINGW64_NT-10.0\n');
    chmodSync(join(bin, 'git'), 0o755);
    const path = `PATH="${bin}:$PATH"; export PATH`;
    await expect(connect(path)).rejects.toThrow(NoGitOnServerError);
    chmodSync(join(bin, 'uname'), 0o755);
    await expect(connect(path)).rejects.toThrow(UnsupportedServerError);
  });
});
