import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { appendFileSync, readFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, head, runGit, writeFile } from './helpers';

describe('GitService integration — interactive rebase', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  describe('interactiveRebase', () => {
    it('reorders commits per the todo list', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'commit A', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'commit B', { 'b.txt': 'B\n' });

      const ran: string[][] = [];
      const host = svc as unknown as { exec: (args: string[], ...rest: unknown[]) => Promise<string> };
      const exec = host.exec.bind(svc);
      host.exec = (args, ...rest) => { ran.push(args); return exec(args, ...rest); };
      // Reorder: pick B before A
      await svc.interactiveRebase(base, [
        { action: 'pick', hash: c2, subject: 'commit B' },
        { action: 'pick', hash: c1, subject: 'commit A' },
      ]);

      const subjects = runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`])
        .trim().split('\n');
      // git log is reverse-chrono, so newest first
      expect(subjects[0]).toBe('commit A');
      expect(subjects[1]).toBe('commit B');
      // It runs through exec() like every other command (env, timeout).
      expect(ran).toContainEqual(['rebase', '-i', base]);
    });

    it('drops commits marked drop', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'keep me', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'drop me', { 'b.txt': 'B\n' });

      await svc.interactiveRebase(base, [
        { action: 'pick', hash: c1, subject: 'keep me' },
        { action: 'drop', hash: c2, subject: 'drop me' },
      ]);

      const subjects = runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`])
        .trim().split('\n');
      expect(subjects).toEqual(['keep me']);
    });

    it('folds a squash after a dropped commit into the kept one, and never into the base', async () => {
      const base = commit(repo.path, 'init');
      const a = commit(repo.path, 'A', { 'a.txt': 'A\n' });
      const b = commit(repo.path, 'B', { 'b.txt': 'B\n' });
      const c = commit(repo.path, 'C', { 'c.txt': 'C\n' });

      await expect(svc.interactiveRebase(base, [
        { action: 'drop', hash: a, subject: 'A', message: 'A\n\nB' },
        { action: 'squash', hash: b, subject: 'B' },
        { action: 'pick', hash: c, subject: 'C' },
      ])).rejects.toThrow('cannot be squash or fixup');
      expect(head(repo.path)).toBe(c);

      await svc.interactiveRebase(base, [
        { action: 'pick', hash: a, subject: 'A', message: 'A and C' },
        { action: 'drop', hash: b, subject: 'B' },
        { action: 'squash', hash: c, subject: 'C' },
      ]);
      expect(runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`]).trim()).toBe('A and C');
      expect(runGit(repo.path, ['ls-tree', '--name-only', 'HEAD']).trim().split('\n')).toEqual(expect.arrayContaining(['a.txt', 'c.txt']));
      expect(runGit(repo.path, ['ls-tree', '--name-only', 'HEAD'])).not.toContain('b.txt');
    });

    it('reword updates the commit message via exec amend', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'old subject', { 'a.txt': 'A\n' });

      await svc.interactiveRebase(base, [
        { action: 'reword', hash: c1, subject: 'old subject', message: 'shiny new subject' },
      ]);

      const subject = runGit(repo.path, ['log', '-1', '--format=%s']).trim();
      expect(subject).toBe('shiny new subject');
    });

    it('does not reword the commit before a reworded pick that came out empty', async () => {
      commit(repo.path, 'init', { 'f.txt': '1\n' });
      const base = head(repo.path);
      const keep = commit(repo.path, 'keep', { 'k.txt': 'k\n' });
      const a = commit(repo.path, 'to two', { 'f.txt': '2\n' });
      const b = commit(repo.path, 'back to one', { 'f.txt': '1\n' });

      // Without `to two`, `back to one` changes nothing: git stops on it as
      // empty, and continuing skips it, leaving HEAD on `keep`.
      await svc.interactiveRebase(base, [
        { action: 'pick', hash: keep, subject: 'keep' },
        { action: 'drop', hash: a, subject: 'to two' },
        { action: 'reword', hash: b, subject: 'back to one', message: 'renamed' },
      ]);
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`]).trim()).toBe('keep');
    });

    it('reword preserves multi-line commit message via printf pipeline', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'old subject', { 'a.txt': 'A\n' });

      await svc.interactiveRebase(base, [
        { action: 'reword', hash: c1, subject: 'old subject', message: 'new subject\n\nbody line one\nbody line two' },
      ]);

      const fullMsg = runGit(repo.path, ['log', '-1', '--format=%B']).trim();
      expect(fullMsg).toBe('new subject\n\nbody line one\nbody line two');
    });

    it.each(['#12 one line', 'subject\n\n#12 fixed'])('reword keeps lines starting with # under commit.cleanup=strip: %j', async message => {
      const base = commit(repo.path, 'init');
      const c1 = commit(repo.path, 'old', { 'a.txt': 'A\n' });
      runGit(repo.path, ['config', 'commit.cleanup', 'strip']);
      await svc.interactiveRebase(base, [{ action: 'reword', hash: c1, subject: 'old', message }]);
      expect(runGit(repo.path, ['log', '-1', '--format=%B']).trim()).toBe(message);
    });

    it('squash collapses commits and uses the provided final message', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'A', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'B', { 'b.txt': 'B\n' });
      const c3 = commit(repo.path, 'C', { 'c.txt': 'C\n' });

      await svc.interactiveRebase(base, [
        { action: 'pick', hash: c1, subject: 'A', message: 'combined ABC' },
        { action: 'squash', hash: c2, subject: 'B' },
        { action: 'squash', hash: c3, subject: 'C' },
      ]);

      // All three commits should now be one commit with the supplied message.
      const subjects = runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`])
        .trim().split('\n').filter(Boolean);
      expect(subjects.length).toBe(1);
      expect(subjects[0]).toBe('combined ABC');
    });

    it('squash uses multi-line combined message from printf pipeline', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'A', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'B', { 'b.txt': 'B\n' });
      const c3 = commit(repo.path, 'C', { 'c.txt': 'C\n' });

      await svc.interactiveRebase(base, [
        { action: 'pick', hash: c1, subject: 'A', message: 'combined title\n\n- item one\n- item two' },
        { action: 'squash', hash: c2, subject: 'B' },
        { action: 'squash', hash: c3, subject: 'C' },
      ]);

      const fullMsg = runGit(repo.path, ['log', '-1', '--format=%B']).trim();
      expect(fullMsg).toBe('combined title\n\n- item one\n- item two');
    });

    it('fixup discards the squashed commits message (no exec amend)', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'keeper', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'absorbed', { 'b.txt': 'B\n' });

      await svc.interactiveRebase(base, [
        { action: 'pick', hash: c1, subject: 'keeper' },
        { action: 'fixup', hash: c2, subject: 'absorbed' },
      ]);

      const subjects = runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`])
        .trim().split('\n').filter(Boolean);
      expect(subjects.length).toBe(1);
      expect(subjects[0]).toBe('keeper');
    });

    it('rejects when first todo entry is squash', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'A', { 'a.txt': 'A\n' });
      await expect(svc.interactiveRebase(base, [
        { action: 'squash', hash: c1, subject: 'A' },
      ])).rejects.toThrow('cannot be squash or fixup');
    });

    it('rejects invalid hex hash before spawning git', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      await expect(svc.interactiveRebase(base, [
        { action: 'pick', hash: 'not-a-hash', subject: 'x' },
      ])).rejects.toThrow('Invalid commit hash');
    });

    it('pauses on an edit action and leaves a resumable rebase instead of throwing', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'commit A', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'commit B', { 'b.txt': 'B\n' });

      // `edit` makes git stop after applying c1, leaving .git/rebase-merge on
      // disk. interactiveRebase must treat that as a successful pause (resolve),
      // not a rejection, so the UI shows the continue/abort banner.
      await expect(svc.interactiveRebase(base, [
        { action: 'edit', hash: c1, subject: 'commit A' },
        { action: 'pick', hash: c2, subject: 'commit B' },
      ])).resolves.toBeUndefined();

      expect((await svc.getOperationState()).type).toBe('rebase');

      // The rebase can be finished from the paused state.
      await svc.continueOperation();
      expect((await svc.getOperationState()).type).toBeNull();
      const subjects = runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`])
        .trim().split('\n').filter(Boolean);
      expect(subjects).toEqual(['commit B', 'commit A']);
    });

    it('treats a mid-replay conflict as a pause (resolves, leaving an in-progress rebase)', async () => {
      commit(repo.path, 'init', { 'a.txt': '1\n' });
      const base = head(repo.path);
      // Two commits touching the same line. Reordering them so the second is
      // replayed on top of the first makes git stop with a conflict, leaving
      // .git/rebase-merge on disk and a non-zero exit — the "paused" branch.
      const c1 = commit(repo.path, 'set to 2', { 'a.txt': '2\n' });
      const c2 = commit(repo.path, 'set to 3', { 'a.txt': '3\n' });

      await expect(svc.interactiveRebase(base, [
        { action: 'pick', hash: c2, subject: 'set to 3' },
        { action: 'pick', hash: c1, subject: 'set to 2' },
      ])).resolves.toBeUndefined();

      expect((await svc.getOperationState()).type).toBe('rebase');
      expect(await svc.getConflictFiles()).toContain('a.txt');

      // Abort to leave the temp repo in a clean state.
      await svc.abortOperation();
      expect((await svc.getOperationState()).type).toBeNull();
    });
  });

  describe('interactiveRebase after the listed commits changed', () => {
    it.each([['a branch commit', false], ['the root', true]])('refuses, keeping a commit made since, from %s', async (_name, fromRoot) => {
      const root = commit(repo.path, 'init');
      const c1 = commit(repo.path, 'A', { 'a.txt': 'A\n' });
      const made = commit(repo.path, 'made meanwhile', { 'b.txt': 'B\n' });
      const listed = fromRoot ? [root, c1] : [c1];

      await expect(svc.interactiveRebase(fromRoot ? null : root, listed.map(hash => ({ action: 'pick', hash, subject: 's' }))))
        .rejects.toMatchObject({ reason: 'rebase-list-changed' });
      expect(head(repo.path)).toBe(made);
      expect((await svc.getOperationState()).type).toBeNull();
    });
  });

  describe('interactiveRebase with a todo git refuses', () => {
    it('throws and leaves the branch where it was instead of a half-open rebase', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const tip = commit(repo.path, 'A', { 'a.txt': 'A\n' });
      const host = svc as unknown as { exec: (args: string[], options?: { env?: Record<string, string> }) => Promise<string> };
      const exec = host.exec.bind(svc);
      host.exec = (args, options) => {
        if (options?.env?.GHG_TODO_FILE) appendFileSync(options.env.GHG_TODO_FILE, 'pick not-a-commit\n');
        return exec(args, options);
      };

      await expect(svc.interactiveRebase(base, [{ action: 'pick', hash: tip, subject: 'A' }])).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBeNull();
      expect(head(repo.path)).toBe(tip);
    });
  });

  describe('interactiveRebase with rebase.updateRefs', () => {
    it('moves a branch stacked inside the rebased range, as git rebase -i does', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      const c1 = commit(repo.path, 'commit A', { 'a.txt': 'A\n' });
      runGit(repo.path, ['branch', 'stacked']);
      const c2 = commit(repo.path, 'commit B', { 'b.txt': 'B\n' });
      runGit(repo.path, ['config', 'rebase.updateRefs', 'true']);

      await svc.interactiveRebase(base, [
        { action: 'reword', hash: c1, subject: 'commit A', message: 'commit A2' },
        { action: 'pick', hash: c2, subject: 'commit B' },
      ]);

      expect(runGit(repo.path, ['log', '-1', '--format=%s', 'stacked']).trim()).toBe('commit A2');
      expect(runGit(repo.path, ['merge-base', '--is-ancestor', 'stacked', 'HEAD'])).toBe('');
    });
  });

  describe('interactiveRebase from root (#129)', () => {
    it('rewords and squashes the root commit with a null base', async () => {
      const root = commit(repo.path, 'root subject', { 'r.txt': 'R\n' });
      const c1 = commit(repo.path, 'second', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'third', { 'b.txt': 'B\n' });

      await svc.interactiveRebase(null, [
        { action: 'reword', hash: root, subject: 'root subject', message: 'new root' },
        { action: 'fixup', hash: c1, subject: 'second' },
        { action: 'pick', hash: c2, subject: 'third' },
      ]);

      const subjects = runGit(repo.path, ['log', '--format=%s']).trim().split('\n');
      expect(subjects).toEqual(['third', 'new root']);
      const rootFiles = runGit(repo.path, ['ls-tree', '--name-only', 'HEAD~1']).trim().split('\n');
      expect(rootFiles.sort()).toEqual(['a.txt', 'r.txt']);
    });

    it('drops the root commit, making the next commit the new root', async () => {
      const root = commit(repo.path, 'root', { 'r.txt': 'R\n' });
      const c1 = commit(repo.path, 'keep', { 'a.txt': 'A\n' });

      await svc.interactiveRebase(null, [
        { action: 'drop', hash: root, subject: 'root' },
        { action: 'pick', hash: c1, subject: 'keep' },
      ]);

      const subjects = runGit(repo.path, ['log', '--format=%s']).trim().split('\n');
      expect(subjects).toEqual(['keep']);
      expect(runGit(repo.path, ['rev-list', '--max-parents=0', 'HEAD']).trim()).toBe(head(repo.path));
    });
  });

  describe('interactiveRebase with uncommitted changes (#131)', () => {
    function seedDirty() {
      commit(repo.path, 'init', { 'tracked.txt': 'orig\n' });
      const base = head(repo.path);
      const c1 = commit(repo.path, 'commit A', { 'a.txt': 'A\n' });
      const c2 = commit(repo.path, 'commit B', { 'b.txt': 'B\n' });
      writeFile(repo.path, 'tracked.txt', 'dirty\n');
      return { base, c1, c2 };
    }

    it('autostash runs on a dirty tree and reapplies the change', async () => {
      const { base, c1, c2 } = seedDirty();

      await svc.interactiveRebase(base, [
        { action: 'pick', hash: c2, subject: 'commit B' },
        { action: 'pick', hash: c1, subject: 'commit A' },
      ], { autostash: true });

      const subjects = runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`]).trim().split('\n');
      expect(subjects).toEqual(['commit A', 'commit B']);
      expect(readFileSync(join(repo.path, 'tracked.txt'), 'utf-8')).toBe('dirty\n');
      expect(runGit(repo.path, ['stash', 'list']).trim()).toBe('');
    });

    it('without autostash a dirty tree is refused and left untouched', async () => {
      const { base, c1, c2 } = seedDirty();
      const before = head(repo.path);

      await expect(svc.interactiveRebase(base, [
        { action: 'pick', hash: c2, subject: 'commit B' },
        { action: 'pick', hash: c1, subject: 'commit A' },
      ])).rejects.toThrow();

      expect(head(repo.path)).toBe(before);
      expect(readFileSync(join(repo.path, 'tracked.txt'), 'utf-8')).toBe('dirty\n');
    });

    it('an explicit autostash: false overrides rebase.autoStash in the config', async () => {
      const { base, c1, c2 } = seedDirty();
      runGit(repo.path, ['config', 'rebase.autoStash', 'true']);
      const before = head(repo.path);

      await expect(svc.interactiveRebase(base, [
        { action: 'pick', hash: c2, subject: 'commit B' },
        { action: 'pick', hash: c1, subject: 'commit A' },
      ], { autostash: false })).rejects.toThrow();

      expect(head(repo.path)).toBe(before);
    });

    it('autostash works for a rebase from the root', async () => {
      const root = commit(repo.path, 'root', { 'tracked.txt': 'orig\n' });
      const c1 = commit(repo.path, 'second', { 'a.txt': 'A\n' });
      writeFile(repo.path, 'tracked.txt', 'dirty\n');

      await svc.interactiveRebase(null, [
        { action: 'reword', hash: root, subject: 'root', message: 'new root' },
        { action: 'pick', hash: c1, subject: 'second' },
      ], { autostash: true });

      expect(runGit(repo.path, ['log', '--format=%s']).trim().split('\n')).toEqual(['second', 'new root']);
      expect(readFileSync(join(repo.path, 'tracked.txt'), 'utf-8')).toBe('dirty\n');
    });
  });

  describe('getRebaseCommits', () => {
    it('lists commits that would be rebased onto base', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      commit(repo.path, 'a', { 'a.txt': 'a\n' });
      commit(repo.path, 'b', { 'b.txt': 'b\n' });

      const commits = await svc.getRebaseCommits(base);
      // Two commits between base and HEAD
      expect(commits.length).toBe(2);
      const subjects = commits.map(c => c.subject);
      expect(subjects).toContain('a');
      expect(subjects).toContain('b');
    });

    it('lists every commit, root included, for a null base (--root)', async () => {
      commit(repo.path, 'init');
      commit(repo.path, 'a', { 'a.txt': 'a\n' });
      commit(repo.path, 'b', { 'b.txt': 'b\n' });

      const commits = await svc.getRebaseCommits(null);
      expect(commits.map(c => c.subject)).toEqual(['init', 'a', 'b']);
    });

    it('leaves merge commits out, keeping the merged branch\'s commits, as git rebase -i does', async () => {
      commit(repo.path, 'init');
      const base = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'side']);
      commit(repo.path, 'side', { 's.txt': 's\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main', { 'm.txt': 'm\n' });
      runGit(repo.path, ['merge', '--no-ff', '-m', 'merge side', 'side']);

      const commits = await svc.getRebaseCommits(base);
      expect(commits.map(c => c.subject).sort()).toEqual(['main', 'side']);
      await svc.interactiveRebase(base, commits.map(c => ({ action: 'pick', hash: c.hash, subject: c.subject })));
      expect((await svc.getOperationState()).type).toBeNull();
      expect(runGit(repo.path, ['log', '--format=%s', `${base}..HEAD`]).trim().split('\n').sort()).toEqual(['main', 'side']);
    });

    it('returns empty when HEAD is at base', async () => {
      commit(repo.path, 'only');
      const commits = await svc.getRebaseCommits(head(repo.path));
      expect(commits).toEqual([]);
    });
  });
});
