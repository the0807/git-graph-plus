import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitService } from '../../git-service';
import { undoableAction } from '../../git-undo';
import { TempRepo, commit, createTempRepo, currentBranch, head, runGit } from './helpers';

describe('undoing the last action', () => {
  let repo: TempRepo;
  let svc: GitService;
  const git = (...args: string[]) => runGit(repo.path, args).trim();
  const status = () => runGit(repo.path, ['status', '--porcelain']).trimEnd();
  const write = (file: string, text: string) => writeFileSync(join(repo.path, file), text);
  const read = (file: string) => readFileSync(join(repo.path, file), 'utf8');
  const undo = async () => {
    const plan = await svc.undoPlan();
    await svc.undo(plan);
    return plan;
  };

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'one', { 'a.txt': 'one\n' });
  });
  afterEach(() => repo.cleanup());

  it('a commit: its changes stay staged, and undoing again brings it back', async () => {
    const one = head(repo.path);
    const two = commit(repo.path, 'two', { 'b.txt': 'b\n' });
    expect(await undo()).toEqual({ kind: 'reset', action: 'commit', message: 'commit: two', mode: 'soft', branch: 'main', from: two, to: one, pushedTo: null });
    expect([head(repo.path), status()]).toEqual([one, 'A  b.txt']);
    expect(await undo()).toMatchObject({ action: 'reset', mode: 'mixed' });
    expect([head(repo.path), status()]).toEqual([two, '']);
  });

  it('an amend', async () => {
    const before = commit(repo.path, 'two', { 'b.txt': 'b\n' });
    write('b.txt', 'amended\n');
    git('commit', '-q', '-a', '--amend', '-m', 'better');
    expect(await undo()).toMatchObject({ action: 'amend', mode: 'soft' });
    expect([head(repo.path), status()]).toEqual([before, 'M  b.txt']);
  });

  it('a merge, keeping uncommitted changes; refused when they are in the way', async () => {
    git('checkout', '-q', '-b', 'topic');
    commit(repo.path, 'topic', { 'a.txt': 'topic\n' });
    git('checkout', '-q', 'main');
    const before = commit(repo.path, 'other', { 'b.txt': 'b\n' });
    git('merge', '-q', '--no-ff', '-m', 'merge', 'topic');
    const merged = head(repo.path);
    write('a.txt', 'local\n');
    await expect(undo()).rejects.toThrow();
    expect([head(repo.path), read('a.txt')]).toEqual([merged, 'local\n']);
    git('checkout', '-q', '--', 'a.txt');
    write('b.txt', 'local\n');
    expect(await undo()).toMatchObject({ action: 'merge', mode: 'keep' });
    expect([head(repo.path), read('a.txt'), read('b.txt')]).toEqual([before, 'one\n', 'local\n']);
  });

  it('a whole rebase, whatever number of commits it picked', async () => {
    git('checkout', '-q', '-b', 'topic');
    commit(repo.path, 't1', { 't1.txt': '1\n' });
    const before = commit(repo.path, 't2', { 't2.txt': '2\n' });
    git('checkout', '-q', 'main');
    commit(repo.path, 'main 2', { 'm.txt': 'm\n' });
    git('rebase', '-q', 'main', 'topic');
    expect(await undo()).toMatchObject({ action: 'rebase', branch: 'topic', to: before });
    expect([head(repo.path), currentBranch(repo.path), status()]).toEqual([before, 'topic', '']);
  });

  it('a hard reset, also after a stash', async () => {
    const two = commit(repo.path, 'two', { 'b.txt': 'b\n' });
    git('reset', '-q', '--hard', 'HEAD~1');
    write('a.txt', 'local\n');
    git('stash', '-q');
    expect(await undo()).toMatchObject({ action: 'reset', mode: 'keep', to: two });
    expect([head(repo.path), read('b.txt'), status()]).toEqual([two, 'b\n', '']);
  });

  it('a checkout, of a branch and of a commit', async () => {
    const one = head(repo.path);
    git('checkout', '-q', '-b', 'topic');
    expect(await undo()).toMatchObject({ kind: 'checkout', to: 'main', detached: false });
    expect(currentBranch(repo.path)).toBe('main');
    git('checkout', '-q', '--detach');
    git('checkout', '-q', 'topic');
    expect(await undo()).toMatchObject({ kind: 'checkout', to: one, detached: true });
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
  });

  it('tells when the upstream already has it', async () => {
    commit(repo.path, 'two', { 'b.txt': 'b\n' });
    git('branch', 'up');
    git('branch', '-q', '-u', 'up');
    expect(await svc.undoPlan()).toMatchObject({ pushedTo: 'refs/heads/up' });
    commit(repo.path, 'three', { 'c.txt': 'c\n' });
    expect(await svc.undoPlan()).toMatchObject({ pushedTo: null });
    // Undoing the reset only brings `three` back: nothing the upstream has leaves.
    git('reset', '-q', '--hard', 'HEAD~1');
    expect(await svc.undoPlan()).toMatchObject({ action: 'reset', pushedTo: null });
  });

  it('is refused once something else was done, and changes nothing', async () => {
    commit(repo.path, 'two', { 'b.txt': 'b\n' });
    const plan = await svc.undoPlan();
    const three = commit(repo.path, 'three', { 'c.txt': 'c\n' });
    await expect(svc.undo(plan)).rejects.toMatchObject({ reason: 'undo-changed' });
    expect(head(repo.path)).toBe(three);
  });

  it('has nothing for a first commit, a deleted branch, an unborn HEAD or during an operation', async () => {
    expect(await svc.undoPlan()).toMatchObject({ kind: 'none', reason: 'unsupported' });
    git('checkout', '-q', '-b', 'topic');
    git('branch', '-q', '-D', 'main');
    expect(await svc.undoPlan()).toMatchObject({ kind: 'none', reason: 'unsupported', message: 'checkout: moving from main to topic' });
    git('bisect', 'start');
    expect(await svc.undoPlan()).toEqual({ kind: 'none', reason: 'busy' });
    const empty = createTempRepo();
    try {
      expect(await new GitService(empty.path).undoPlan()).toEqual({ kind: 'none', reason: 'empty' });
    } finally {
      empty.cleanup();
    }
  });
});

describe('undoableAction', () => {
  it.each([
    ['commit (merge): Merge x', 'merge'],
    ['merge topic: Fast-forward', 'merge'],
    ['commit (cherry-pick): x (finish): y', 'cherry-pick'],
    ['revert: Revert "m"', 'revert'],
    ['pull -q --rebase: Fast-forward', 'pull'],
    ['pull -q origin main (finish): returning to refs/heads/main', 'rebase'],
    ['rebase -i (finish): returning to refs/heads/main', 'rebase'],
    ['rebase (abort): returning to refs/heads/main', null],
    ['commit (initial): one', null],
    ['clone: from /x', null],
  ])('%s', (message, action) => {
    expect(undoableAction(message)).toBe(action);
  });
});
