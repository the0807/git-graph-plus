import { execFileSync } from 'child_process';
import { appendFileSync, existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { delimiter, dirname, join } from 'path';
import { setGitBinaryPath } from '../../git-binary';

/**
 * Spins up a fresh git repository in a temp directory for one test, plus a
 * tearDown that the caller is expected to invoke from `afterEach`. Repos are
 * always created with a deterministic identity, `main` as the initial
 * branch, and `commit.gpgsign=false` so signing prompts never block tests.
 */
export interface TempRepo {
  path: string;
  cleanup(): void;
}

/** No config file, on every platform: Git for Windows maps this name itself, and can't open os.devNull. */
export const NO_CONFIG = '/dev/null';

const NOISY_ENV_OVERRIDES = {
  // Prevent CI / user config from interfering with deterministic repos.
  GIT_CONFIG_GLOBAL: NO_CONFIG,
  GIT_CONFIG_SYSTEM: NO_CONFIG,
  GIT_AUTHOR_NAME: 'Test Author',
  GIT_AUTHOR_EMAIL: 'author@example.com',
  GIT_COMMITTER_NAME: 'Test Committer',
  GIT_COMMITTER_EMAIL: 'committer@example.com',
  GIT_AUTHOR_DATE: '2024-01-01T00:00:00+00:00',
  GIT_COMMITTER_DATE: '2024-01-01T00:00:00+00:00',
  // Tests read bare remotes by running git inside them, which Git 3.0 refuses
  // by default. Only runGit gets this: GitService runs with git's own default.
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'safe.bareRepository',
  GIT_CONFIG_VALUE_0: 'all',
  // `LC_ALL=C` makes porcelain output deterministic across locales.
  LC_ALL: 'C',
};

/**
 * Absolute path of the git on PATH. Spawning a bare `git` makes Node try each
 * PATH entry in turn, and on macOS every miss is a costly failed posix_spawn:
 * with the vitest worker's long PATH that added ~80ms to each git call.
 */
function resolveGitOnPath(): string {
  const names = process.platform === 'win32' ? ['git.exe', 'git.cmd'] : ['git'];
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (dir && existsSync(candidate)) return candidate;
    }
  }
  return 'git';
}

/**
 * macOS's /usr/bin/git only looks up the developer tools' git and runs it,
 * which costs ~9ms on every call: run that one directly.
 */
function skipAppleLauncher(git: string): string {
  if (git !== '/usr/bin/git' || process.platform !== 'darwin') return git;
  const real = join(execFileSync(git, ['--exec-path'], { encoding: 'utf-8' }).trim(), 'git');
  return existsSync(real) ? real : git;
}

const GIT = skipAppleLauncher(resolveGitOnPath());
// GitService spawns getGitBinaryPath(); point it at the same resolved binary.
setGitBinaryPath(GIT);

// execFileSync, not execSync: no shell per call and no POSIX quoting, which
// cmd.exe on Windows would not understand.
export function runGit(cwd: string, args: string[], input?: string): string {
  return execFileSync(GIT, args, {
    cwd,
    encoding: 'utf-8',
    input,
    env: { ...process.env, ...NOISY_ENV_OVERRIDES },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

const REPO_CONFIG = `[commit]
	gpgsign = false
[tag]
	gpgsign = false
[user]
	name = Test User
	email = test@example.com
`;

/** Make `path` (created when missing) a repo on `main`, with an identity and without signing. */
export function initRepo(path: string): void {
  mkdirSync(path, { recursive: true });
  runGit(path, ['init', '--initial-branch=main']);
  // Written at once: a `git config` per key is four more processes per test.
  appendFileSync(join(path, '.git', 'config'), REPO_CONFIG);
}

export function createTempRepo(opts: { bare?: boolean } = {}): TempRepo {
  const path = mkdtempSync(join(tmpdir(), 'ggp-it-'));
  if (opts.bare) runGit(path, ['init', '--bare', '--initial-branch=main']);
  else initRepo(path);
  return {
    path,
    cleanup() {
      try { rmSync(path, { recursive: true, force: true }); } catch { /* best effort */ }
    },
  };
}

export function writeFile(repoPath: string, relPath: string, content: string): void {
  const full = join(repoPath, relPath);
  const dir = dirname(full);
  if (dir !== repoPath) mkdirSync(dir, { recursive: true });
  writeFileSync(full, content);
}

/**
 * Writes the given files (path → content) and creates a single commit. With
 * no files, creates an `--allow-empty` commit so tests can build chains of
 * empty commits cheaply.
 */
export function commit(repoPath: string, message: string, files?: Record<string, string>): string {
  if (files) {
    for (const [name, content] of Object.entries(files)) writeFile(repoPath, name, content);
    runGit(repoPath, ['add', '-A']);
    runGit(repoPath, ['commit', '-m', message]);
  } else {
    runGit(repoPath, ['commit', '--allow-empty', '-m', message]);
  }
  return runGit(repoPath, ['rev-parse', 'HEAD']).trim();
}

/** Returns HEAD's full SHA. */
export function head(repoPath: string): string {
  return runGit(repoPath, ['rev-parse', 'HEAD']).trim();
}

/** Returns the current branch name (empty if detached). */
export function currentBranch(repoPath: string): string {
  return runGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
}

/**
 * Builds a repo with the topology: `main` (3 commits) and `feature` (2
 * additional commits branched from the second main commit). Useful as a
 * common starting point for branch/merge/rebase tests.
 */
export function seedBranches(repoPath: string): { mainTip: string; featureBase: string; featureTip: string } {
  commit(repoPath, 'init', { 'README.md': 'init\n' });
  const base = commit(repoPath, 'main second', { 'a.txt': 'a\n' });
  const mainTip = commit(repoPath, 'main third', { 'b.txt': 'b\n' });
  runGit(repoPath, ['checkout', '-b', 'feature', base]);
  commit(repoPath, 'feature first', { 'feature1.txt': 'f1\n' });
  const featureTip = commit(repoPath, 'feature second', { 'feature2.txt': 'f2\n' });
  runGit(repoPath, ['checkout', 'main']);
  return { mainTip, featureBase: base, featureTip };
}
