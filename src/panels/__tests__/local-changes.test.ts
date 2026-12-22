import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s }, window: { showWarningMessage: vi.fn() } }));

import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git/git-service';
import { checkoutOptionsFor, checkoutWithLocalChanges, setAsideLocalChanges, stashIfDirty, switchToBranch } from '../local-changes';
import { type TempRepo, commit, createTempRepo, runGit } from '../../git/__tests__/integration/helpers';

describe('discarding local changes before a checkout', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  it('behaves like git checkout -f: tracked changes go, unrelated untracked files stay', async () => {
    commit(repo.path, 'init', { 'a.txt': 'a\n' });
    runGit(repo.path, ['checkout', '-b', 'other']);
    commit(repo.path, 'other', { 'clash.txt': 'theirs\n' });
    runGit(repo.path, ['checkout', 'main']);
    writeFileSync(join(repo.path, 'a.txt'), 'edited\n');
    writeFileSync(join(repo.path, 'clash.txt'), 'mine\n');
    writeFileSync(join(repo.path, 'keep.txt'), 'keep\n');

    await setAsideLocalChanges(svc, 'discard');
    await svc.checkout('other', checkoutOptionsFor('discard'));

    expect(readFileSync(join(repo.path, 'a.txt'), 'utf8')).toBe('a\n');
    expect(readFileSync(join(repo.path, 'clash.txt'), 'utf8')).toBe('theirs\n');
    expect(existsSync(join(repo.path, 'keep.txt'))).toBe(true);
  });

  it('drops tracked changes even when no checkout follows', async () => {
    commit(repo.path, 'init', { 'a.txt': 'a\n' });
    writeFileSync(join(repo.path, 'a.txt'), 'edited\n');
    runGit(repo.path, ['add', 'a.txt']);
    writeFileSync(join(repo.path, 'keep.txt'), 'keep\n');

    await setAsideLocalChanges(svc, 'discard');

    expect(readFileSync(join(repo.path, 'a.txt'), 'utf8')).toBe('a\n');
    expect(existsSync(join(repo.path, 'keep.txt'))).toBe(true);
  });
});

describe('stashIfDirty and switchToBranch', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'init', { 'a.txt': 'a\n' });
  });
  afterEach(() => repo.cleanup());

  it('names the stash it made, so a clean tree never pops an older stash', async () => {
    writeFileSync(join(repo.path, 'a.txt'), 'edited\n');
    expect(await stashIfDirty(svc, 'first')).toBe(runGit(repo.path, ['rev-parse', 'refs/stash']).trim());
    expect(await stashIfDirty(svc, 'nothing to stash')).toBe(null);
    expect(runGit(repo.path, ['stash', 'list']).trim().split('\n')).toHaveLength(1);
  });

  it('puts back its own stash when another one was made meanwhile', async () => {
    writeFileSync(join(repo.path, 'a.txt'), 'edited\n');
    await expect(checkoutWithLocalChanges(svc, 'stash', async () => {
      writeFileSync(join(repo.path, 'a.txt'), 'other\n');
      runGit(repo.path, ['stash', 'push', '-m', 'other']);
      throw new Error('checkout failed');
    })).rejects.toThrow('checkout failed');
    expect(readFileSync(join(repo.path, 'a.txt'), 'utf8')).toBe('edited\n');
    expect(runGit(repo.path, ['stash', 'list', '--format=%gs']).trim()).toBe('On main: other');
  });

  it('puts stashed changes back when the checkout they made way for fails', async () => {
    writeFileSync(join(repo.path, 'a.txt'), 'edited\n');
    await expect(checkoutWithLocalChanges(svc, 'stash', () => svc.checkout('no-such-branch'))).rejects.toThrow('no-such-branch');
    expect(readFileSync(join(repo.path, 'a.txt'), 'utf8')).toBe('edited\n');
    expect(runGit(repo.path, ['stash', 'list'])).toBe('');
  });

  it('checks a branch out only when it is not already current', async () => {
    runGit(repo.path, ['branch', 'other']);
    await switchToBranch(svc, 'other', undefined);
    expect(runGit(repo.path, ['branch', '--show-current']).trim()).toBe('other');

    writeFileSync(join(repo.path, 'a.txt'), 'edited\n');
    await switchToBranch(svc, 'other', 'keep');
    expect(readFileSync(join(repo.path, 'a.txt'), 'utf8')).toBe('edited\n');
  });
});
