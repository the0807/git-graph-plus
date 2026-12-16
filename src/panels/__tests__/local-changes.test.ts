import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git/git-service';
import { checkoutOptionsFor, setAsideLocalChanges } from '../local-changes';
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
