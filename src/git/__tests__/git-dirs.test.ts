import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveGitDirs } from '../git-dirs';

describe('resolveGitDirs', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'git-dirs-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('returns <repo>/.git for a regular repo where .git is a directory', () => {
    const repo = join(root, 'regular');
    mkdirSync(join(repo, '.git'), { recursive: true });
    const out = resolveGitDirs(repo);
    expect(out.gitDir).toBe(join(repo, '.git'));
    expect(out.commonDir).toBe(join(repo, '.git'));
  });

  it('resolves the per-worktree gitdir when .git is a file', () => {
    // Layout:
    //   <root>/main/.git/   (the main gitdir)
    //   <root>/main/.git/worktrees/feat/   (per-worktree gitdir)
    //   <root>/wt/.git                     (the file: "gitdir: <abs path>")
    const mainGit = join(root, 'main', '.git');
    const wtGitDir = join(mainGit, 'worktrees', 'feat');
    mkdirSync(wtGitDir, { recursive: true });
    writeFileSync(join(wtGitDir, 'commondir'), mainGit + '\n');

    const wt = join(root, 'wt');
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, '.git'), `gitdir: ${wtGitDir}\n`);

    const out = resolveGitDirs(wt);
    expect(out.gitDir).toBe(wtGitDir);
    expect(out.commonDir).toBe(mainGit);
  });

  it('resolves a relative gitdir target in the .git file', () => {
    const mainGit = join(root, 'main', '.git');
    const wtGitDir = join(mainGit, 'worktrees', 'feat');
    mkdirSync(wtGitDir, { recursive: true });
    writeFileSync(join(wtGitDir, 'commondir'), '../..\n');

    const wt = join(root, 'wt');
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, '.git'), `gitdir: ../main/.git/worktrees/feat\n`);

    const out = resolveGitDirs(wt);
    expect(out.gitDir).toBe(wtGitDir);
    expect(out.commonDir).toBe(mainGit);
  });

  it('falls back to <repo>/.git when nothing exists', () => {
    const missing = join(root, 'missing');
    const out = resolveGitDirs(missing);
    expect(out.gitDir).toBe(join(missing, '.git'));
    expect(out.commonDir).toBe(join(missing, '.git'));
  });
});
