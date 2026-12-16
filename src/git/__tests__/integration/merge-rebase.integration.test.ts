import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, currentBranch, head, runGit, seedBranches, writeFile } from './helpers';

describe('GitService integration — merge / rebase / cherry-pick / revert', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  describe('merge', () => {
    it('fast-forwards when target is ahead of HEAD', async () => {
      const { mainTip, featureTip } = seedBranches(repo.path);
      // main is at mainTip (3rd commit), feature has 2 extra. Reset main to base to allow ff.
      runGit(repo.path, ['reset', '--hard', mainTip]);
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic-only');
      const topicTip = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);

      await svc.merge('topic');
      expect(head(repo.path)).toBe(topicTip);
      void featureTip;
    });

    it('no-ff creates a merge commit even when fast-forward possible', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic-only');
      const topicTip = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);

      await svc.merge('topic', { noFf: true });
      const newHead = head(repo.path);
      expect(newHead).not.toBe(topicTip);
      // Merge commit has 2 parents
      const parents = runGit(repo.path, ['log', '-1', '--format=%P']).trim().split(/\s+/);
      expect(parents.length).toBe(2);
    });

    it('records an in-progress merge state on conflict', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left edit', { 'a.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'right edit', { 'a.txt': 'right\n' });

      await expect(svc.merge('left')).rejects.toThrow();
      const state = await svc.getOperationState();
      expect(state.type).toBe('merge');

      await svc.abortMerge();
      const cleared = await svc.getOperationState();
      expect(cleared.type).toBeNull();
    });

    it('squash merge commits with the message given', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic 1', { 'b.txt': 'b\n' });
      runGit(repo.path, ['checkout', 'main']);

      await svc.merge('topic', { squash: true, message: 'Add b\n\nsquashed from topic' });
      expect(runGit(repo.path, ['log', '-1', '--format=%B']).trim()).toBe('Add b\n\nsquashed from topic');
    });

    it('squashMergeMessage is exactly the SQUASH_MSG git merge --squash writes, whatever the log config', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'first', { 'b.txt': 'b\n' });
      runGit(repo.path, ['commit', '--allow-empty', '-m', 'second', '-m', 'body line']);
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main only', { 'e.txt': 'e\n' });
      for (const [k, v] of [['log.date', 'iso'], ['log.decorate', 'full'], ['log.abbrevCommit', 'true'], ['log.showSignature', 'false'], ['log.mailmap', 'true']]) {
        runGit(repo.path, ['config', k, v]);
      }

      const ours = await svc.squashMergeMessage('topic');
      runGit(repo.path, ['merge', '--squash', 'topic']);
      expect(ours).toBe(readFileSync(join(repo.path, '.git', 'SQUASH_MSG'), 'utf8'));
    });

    describe('commitRange', () => {
      beforeEach(() => {
        commit(repo.path, 'init', { 'a.txt': 'a\n' });
        runGit(repo.path, ['checkout', '-b', 'topic']);
        commit(repo.path, 'topic 1', { 'b.txt': 'b\n' });
        commit(repo.path, 'topic 2', { 'c.txt': 'c\n' });
        commit(repo.path, 'topic 3', { 'd.txt': 'd\n' });
        runGit(repo.path, ['checkout', 'main']);
        commit(repo.path, 'main only', { 'e.txt': 'e\n' });
      });

      it('between: what a merge brings in, newest first, capped, with the total', async () => {
        const { commits, total } = await svc.commitRange({ kind: 'between', from: 'HEAD', to: 'topic' }, 2);
        expect(commits.map(c => c.subject)).toEqual(['topic 3', 'topic 2']);
        expect(total).toBe(3);
        await expect(svc.commitRange({ kind: 'between', from: 'HEAD', to: '--all' })).rejects.toThrow();
      });

      it('notOnRemote: the commits no ref of the remote has', async () => {
        runGit(repo.path, ['update-ref', 'refs/remotes/fork/old', 'topic~2']);
        runGit(repo.path, ['update-ref', 'refs/remotes/other/all', 'topic']);
        const { commits, total } = await svc.commitRange({ kind: 'notOnRemote', remote: 'fork', to: 'topic' });
        expect(commits.map(c => c.subject)).toEqual(['topic 3', 'topic 2']);
        expect(total).toBe(2);
      });

      it('rebase: what git rebase replays, without merges or changes onto already has', async () => {
        runGit(repo.path, ['cherry-pick', runGit(repo.path, ['rev-parse', 'topic~1']).trim()]);
        runGit(repo.path, ['checkout', '-b', 'side', 'topic']);
        commit(repo.path, 'side 1', { 'g.txt': 'g\n' });
        runGit(repo.path, ['checkout', 'topic']);
        commit(repo.path, 'topic 4', { 'f.txt': 'f\n' });
        runGit(repo.path, ['merge', '--no-ff', '--no-edit', 'side']);
        const { commits, total } = await svc.commitRange({ kind: 'rebase', onto: 'main', branch: 'topic' });
        expect(commits.map(c => c.subject).sort()).toEqual(['side 1', 'topic 1', 'topic 3', 'topic 4']);
        expect(total).toBe(4);
      });
    });

    it('squash merge collapses the branch into a single non-merge commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      const mainBase = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic 1', { 'b.txt': 'b\n' });
      commit(repo.path, 'topic 2', { 'c.txt': 'c\n' });
      runGit(repo.path, ['checkout', 'main']);

      await svc.merge('topic', { squash: true });
      // squash → a fresh single-parent commit (no merge commit), parented on main.
      const parents = runGit(repo.path, ['log', '-1', '--format=%P']).trim().split(/\s+/).filter(Boolean);
      expect(parents).toEqual([mainBase]);
      // Both topic files landed.
      const files = runGit(repo.path, ['show', '--name-only', '--format=', 'HEAD']).trim().split('\n');
      expect(files).toEqual(expect.arrayContaining(['b.txt', 'c.txt']));
    });
  });

  describe('rebase', () => {
    it('replays HEAD onto target', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      const baseCommit = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic 1', { 't1.txt': '1\n' });
      const topic1 = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main 2', { 'm2.txt': '2\n' });
      const mainTip = head(repo.path);

      runGit(repo.path, ['checkout', 'topic']);
      await svc.rebase('main');

      // After rebase: topic's tip parent should be mainTip
      const newParents = runGit(repo.path, ['log', '-1', '--format=%P']).trim().split(/\s+/);
      expect(newParents[0]).toBe(mainTip);
      // Original topic1 commit hash is gone (recomposed)
      expect(head(repo.path)).not.toBe(topic1);
      void baseCommit;
    });

    it('abortRebase restores state on conflict', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edit', { 'a.txt': 'topic\n' });
      const topicTip = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      runGit(repo.path, ['checkout', 'topic']);
      await expect(svc.rebase('main')).rejects.toThrow();

      const state = await svc.getOperationState();
      expect(state.type).toBe('rebase');

      await svc.abortRebase();
      // After abort, we're back to topic's original tip
      expect(head(repo.path)).toBe(topicTip);
    });
  });

  describe('cherryPick', () => {
    it('applies a commit from another branch', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      const pickMe = commit(repo.path, 'feature change', { 'feat.txt': 'x\n' });
      runGit(repo.path, ['checkout', 'main']);

      await svc.cherryPick(pickMe);

      const subject = runGit(repo.path, ['log', '-1', '--format=%s']).trim();
      expect(subject).toBe('feature change');
      // The picked file should be present on main now
      expect(readFileSync(join(repo.path, 'feat.txt'), 'utf-8')).toBe('x\n');
    });

    it('applies multiple commits in the given order', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      const c1 = commit(repo.path, 'feat one', { 'f1.txt': '1\n' });
      const c2 = commit(repo.path, 'feat two', { 'f2.txt': '2\n' });
      runGit(repo.path, ['checkout', 'main']);

      await svc.cherryPick([c1, c2]);

      const subjects = runGit(repo.path, ['log', '-2', '--format=%s']).trim().split('\n');
      expect(subjects).toEqual(['feat two', 'feat one']); // newest first in log
      expect(readFileSync(join(repo.path, 'f1.txt'), 'utf-8')).toBe('1\n');
      expect(readFileSync(join(repo.path, 'f2.txt'), 'utf-8')).toBe('2\n');
    });

    it('applies a merge commit relative to its first parent', async () => {
      const base = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'feature change', { 'feat.txt': 'x\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main change', { 'main.txt': 'm\n' });
      runGit(repo.path, ['merge', '--no-ff', 'feature', '-m', 'merge feature']);
      const mergeCommit = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'target', base]);

      await svc.cherryPick(mergeCommit);

      expect(runGit(repo.path, ['log', '-1', '--format=%s']).trim()).toBe('merge feature');
      // Only what the merge brought in (vs. its first parent) is applied.
      expect(existsSync(join(repo.path, 'feat.txt'))).toBe(true);
      expect(existsSync(join(repo.path, 'main.txt'))).toBe(false);
    });

    it('applies a mix of merge and non-merge commits in one go', async () => {
      const base = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'feature change', { 'feat.txt': 'x\n' });
      runGit(repo.path, ['checkout', 'main']);
      runGit(repo.path, ['merge', '--no-ff', 'feature', '-m', 'merge feature']);
      const mergeCommit = head(repo.path);
      const plain = commit(repo.path, 'after merge', { 'after.txt': 'y\n' });
      runGit(repo.path, ['checkout', '-b', 'target', base]);

      await svc.cherryPick([mergeCommit, plain]);

      const subjects = runGit(repo.path, ['log', '-2', '--format=%s']).trim().split('\n');
      expect(subjects).toEqual(['after merge', 'merge feature']);
      expect(existsSync(join(repo.path, 'feat.txt'))).toBe(true);
      expect(existsSync(join(repo.path, 'after.txt'))).toBe(true);
    });

    it('with noCommit stages changes without committing', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      const pickMe = commit(repo.path, 'feature change', { 'feat.txt': 'x\n' });
      runGit(repo.path, ['checkout', 'main']);

      const beforeTip = head(repo.path);
      await svc.cherryPick(pickMe, { noCommit: true });

      expect(head(repo.path)).toBe(beforeTip); // no new commit
      const { staged } = await svc.getUncommittedDiff();
      expect(staged.some(s => s.path === 'feat.txt')).toBe(true);
    });

    it('leaves a cherry-pick in progress on conflict (detectable + abortable)', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      const conflicting = commit(repo.path, 'feature edit', { 'a.txt': 'feature\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      await expect(svc.cherryPick(conflicting)).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('cherry-pick');

      await svc.abortOperation();
      expect((await svc.getOperationState()).type).toBeNull();
    });
  });

  describe('revert', () => {
    it('creates an inverse commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'second', { 'a.txt': 'two\n' });

      await svc.revert(target);

      // After revert, a.txt should be back to "one"
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('one\n');
      // And a new commit recorded
      const subject = runGit(repo.path, ['log', '-1', '--format=%s']).trim();
      expect(subject).toMatch(/Revert/i);
    });

    it('with noCommit stages the inverse without committing', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'second', { 'a.txt': 'two\n' });
      const beforeTip = head(repo.path);

      await svc.revert(target, { noCommit: true });

      expect(head(repo.path)).toBe(beforeTip);
      const { staged } = await svc.getUncommittedDiff();
      expect(staged.some(s => s.path === 'a.txt')).toBe(true);
    });

    it('leaves a revert in progress on conflict (detectable + abortable)', async () => {
      // Revert an old commit whose lines have since changed → conflict.
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'second', { 'a.txt': 'two\n' });
      commit(repo.path, 'third', { 'a.txt': 'three\n' });

      await expect(svc.revert(target)).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('revert');

      await svc.abortOperation();
      expect((await svc.getOperationState()).type).toBeNull();
    });
  });

  describe('commitFixup', () => {
    it('commits staged changes as a fixup! of the target commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'add feature', { 'feat.txt': 'x\n' });
      commit(repo.path, 'later work', { 'b.txt': 'b\n' });

      // Stage a change to fold into the target later.
      writeFile(repo.path, 'feat.txt', 'x\ny\n');
      runGit(repo.path, ['add', '-A']);

      await svc.commitFixup(target);

      // A new commit is created on top, with the conventional fixup! subject.
      const subject = runGit(repo.path, ['log', '-1', '--format=%s']).trim();
      expect(subject).toBe('fixup! add feature');
    });
  });

  describe('commitAmendFixup', () => {
    const lastMessage = () => runGit(repo.path, ['log', '-1', '--format=%B']).trim();
    const changedInHead = () => runGit(repo.path, ['diff', 'HEAD~1', '--name-only']).trim();

    it('commits staged changes as amend! with the new message', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'add feature', { 'feat.txt': 'x\n' });
      commit(repo.path, 'later work', { 'b.txt': 'b\n' });
      writeFile(repo.path, 'feat.txt', 'x\ny\n');
      runGit(repo.path, ['add', '-A']);

      await svc.commitAmendFixup(target, 'add better feature\n\nWith details');

      expect(lastMessage()).toBe('amend! add feature\n\nadd better feature\n\nWith details');
      expect(changedInHead()).toBe('feat.txt');
    });

    it('creates a message-only marker when nothing is staged', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'add feature', { 'feat.txt': 'x\n' });

      await svc.commitAmendFixup(target, 'renamed feature');

      expect(lastMessage()).toBe('amend! add feature\n\nrenamed feature');
      expect(changedInHead()).toBe('');
    });

    it('keeps # lines and quotes in the message', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'add feature', { 'feat.txt': 'x\n' });

      await svc.commitAmendFixup(target, '"quoted" title\n\n#123 note');

      expect(lastMessage()).toBe('amend! add feature\n\n"quoted" title\n\n#123 note');
    });

    it('rejects a target with an empty subject (the marker could never fold)', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      writeFile(repo.path, 'feat.txt', 'x\n');
      runGit(repo.path, ['add', '-A']);
      runGit(repo.path, ['commit', '-q', '--allow-empty-message', '-m', '']);
      const target = head(repo.path);

      await expect(svc.commitAmendFixup(target, 'named now')).rejects.toThrow('has no subject');
    });

    it('is folded by rebase --autosquash like git does', async () => {
      const root = commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'add feature', { 'feat.txt': 'x\n' });
      commit(repo.path, 'later work', { 'b.txt': 'b\n' });
      writeFile(repo.path, 'feat.txt', 'x\ny\n');
      runGit(repo.path, ['add', '-A']);
      await svc.commitAmendFixup(target, 'add better feature');

      runGit(repo.path, ['-c', 'sequence.editor=true', 'rebase', '-i', '--autosquash', root]);

      const subjects = runGit(repo.path, ['log', '--format=%s', `${root}..HEAD`]).trim().split('\n');
      expect(subjects).toEqual(['later work', 'add better feature']);
      expect(runGit(repo.path, ['show', 'HEAD~1:feat.txt'])).toBe('x\ny\n');
    });
  });

  describe('getConflictFiles + continueOperation', () => {
    it('lists files with conflict markers during merge', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left', { 'a.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'right', { 'a.txt': 'right\n' });

      await expect(svc.merge('left')).rejects.toThrow();
      const conflicts = await svc.getConflictFiles();
      expect(conflicts).toContain('a.txt');

      // resolve and continue
      const { writeFileSync } = await import('fs');
      writeFileSync(join(repo.path, 'a.txt'), 'merged\n');
      await svc.stageFile('a.txt');
      await svc.continueOperation();

      expect(currentBranch(repo.path)).toBe('main');
      expect((await svc.getOperationState()).type).toBeNull();
    });
  });

  describe('continueOperation — dispatch by operation type', () => {
    it('finalizes a cherry-pick after the conflict is resolved', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      const target = commit(repo.path, 'feature edit', { 'a.txt': 'feature\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      await expect(svc.cherryPick(target)).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('cherry-pick');

      const { writeFileSync } = await import('fs');
      writeFileSync(join(repo.path, 'a.txt'), 'resolved\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('resolved\n');
    });

    it('finalizes a revert after the conflict is resolved', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'change', { 'a.txt': 'two\n' });
      commit(repo.path, 'further change', { 'a.txt': 'three\n' });

      await expect(svc.revert(target)).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('revert');

      const { writeFileSync } = await import('fs');
      writeFileSync(join(repo.path, 'a.txt'), 'reverted\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('reverted\n');
    });

    it('resumes a rebase after the conflict is resolved (dispatches to rebase --continue)', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edit', { 'a.txt': 'topic\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      runGit(repo.path, ['checkout', 'topic']);
      await expect(svc.rebase('main')).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('rebase');

      const { writeFileSync } = await import('fs');
      writeFileSync(join(repo.path, 'a.txt'), 'resolved\n');
      // Go through the generic dispatcher rather than continueRebase() directly.
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
    });

    it('commits a squashed merge left in the SQUASH_MSG state', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'feature work', { 'f.txt': 'f\n' });
      runGit(repo.path, ['checkout', 'main']);

      // Raw `merge --squash` stages the changes and writes SQUASH_MSG without
      // committing — exactly the state the squash branch of continueOperation handles.
      runGit(repo.path, ['merge', '--squash', 'feature']);
      expect((await svc.getOperationState()).type).toBe('squash');

      await svc.continueOperation();

      // The squash commit is finalized: SQUASH_MSG is consumed and f.txt landed
      // as a single non-merge commit on main.
      expect((await svc.getOperationState()).type).toBeNull();
      expect(readFileSync(join(repo.path, 'f.txt'), 'utf-8')).toBe('f\n');
      const parents = runGit(repo.path, ['log', '-1', '--format=%P']).trim().split(/\s+/).filter(Boolean);
      expect(parents.length).toBe(1);
    });

    it('stages only the conflicted files, not unrelated untracked ones', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left', { 'a.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'right', { 'a.txt': 'right\n' });

      await expect(svc.merge('left')).rejects.toThrow();
      const { writeFileSync } = await import('fs');
      writeFileSync(join(repo.path, 'a.txt'), 'merged\n');
      writeFileSync(join(repo.path, 'scratch.log'), 'not part of the merge\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      const committed = runGit(repo.path, ['show', '--name-only', '--format=', 'HEAD']).trim().split('\n');
      expect(committed).not.toContain('scratch.log');
      expect(runGit(repo.path, ['status', '--porcelain'])).toContain('?? scratch.log');
    });

    it('resolves a conflicted file with a non-ASCII name', async () => {
      const name = '한글.txt';
      commit(repo.path, 'init', { [name]: 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left', { [name]: 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'right', { [name]: 'right\n' });

      await expect(svc.merge('left')).rejects.toThrow();
      expect(await svc.getConflictFiles()).toEqual([name]);
      const { writeFileSync } = await import('fs');
      writeFileSync(join(repo.path, name), 'merged\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
    });

    it('aborting a squash keeps unrelated local edits', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n', 'u.txt': 'u\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'feature work', { 'f.txt': 'f\n' });
      runGit(repo.path, ['checkout', 'main']);
      const { writeFileSync } = await import('fs');
      writeFileSync(join(repo.path, 'u.txt'), 'local edit\n');

      runGit(repo.path, ['merge', '--squash', 'feature']);
      expect((await svc.getOperationState()).type).toBe('squash');
      await svc.abortOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(existsSync(join(repo.path, 'f.txt'))).toBe(false);
      expect(readFileSync(join(repo.path, 'u.txt'), 'utf-8')).toBe('local edit\n');
    });
  });

  describe('log() — stash insertion', () => {
    it('inserts stash entries into the commit list near their base commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const beforeStash = head(repo.path);
      // Dirty the tree and stash
      const { writeFileSync } = await import('fs');
      writeFileSync(`${repo.path}/a.txt`, 'two\n');
      await svc.stashSave('wip-stash-1');

      const commits = await svc.log();
      const stashRow = commits.find(c => c.refs.some(r => r.type === 'stash'));
      expect(stashRow).toBeDefined();
      // Stash's first parent should be the commit it was based on.
      expect(stashRow?.parents).toEqual([beforeStash]);
      // The subject is overridden to the stash message.
      expect(stashRow?.subject).toContain('wip-stash-1');
    });

    it('keeps a stash attached to the tree when its base branch was deleted (#52)', async () => {
      // Shared root on main; feature branches off and adds its own commit.
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      const featureTip = commit(repo.path, 'feature work', { 'f.txt': 'f\n' });
      // Stash on top of feature, then abandon feature so the stash base is no
      // longer reachable from any branch/tag — only the stash ref points at it.
      const { writeFileSync } = await import('fs');
      writeFileSync(`${repo.path}/f.txt`, 'dirty\n');
      await svc.stashSave('wip-on-feature');
      runGit(repo.path, ['checkout', 'main']);
      runGit(repo.path, ['branch', '-D', 'feature']);

      const commits = await svc.log();
      const hashes = new Set(commits.map(c => c.hash));
      const stashRow = commits.find(c => c.refs.some(r => r.type === 'stash'));
      expect(stashRow).toBeDefined();
      // The stash must connect to the tree: its base commit (first parent) has
      // to be present in the graph, otherwise the badge floats orphaned (#52).
      expect(stashRow?.parents[0]).toBe(featureTip);
      expect(hashes.has(featureTip)).toBe(true);
    });
  });

  describe('rebase state machine — continueRebase / skipRebase', () => {
    it('continueRebase resumes after resolving conflict', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edit', { 'a.txt': 'topic\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      runGit(repo.path, ['checkout', 'topic']);
      await expect(svc.rebase('main')).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('rebase');

      // Resolve and continue
      const { writeFileSync } = await import('fs');
      writeFileSync(`${repo.path}/a.txt`, 'resolved\n');
      await svc.stageFile('a.txt');
      await svc.continueRebase();

      expect((await svc.getOperationState()).type).toBeNull();
    });

    it('skipRebase drops the offending commit and finishes', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edit', { 'a.txt': 'topic\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      runGit(repo.path, ['checkout', 'topic']);
      await expect(svc.rebase('main')).rejects.toThrow();

      await svc.skipRebase();
      expect((await svc.getOperationState()).type).toBeNull();
    });
  });

  describe('drag-to-rebase-merge sequences', () => {
    it('drag-rebase: checkout source then rebase onto target replays source on top of target', async () => {
      // Set up diverging branches: main and feature both start from a common base commit.
      commit(repo.path, 'base', { 'base.txt': 'base\n' });
      const baseCommit = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'feature']);
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'on main', { 'main.txt': 'main\n' });
      const mainTip = head(repo.path);
      runGit(repo.path, ['checkout', 'feature']);
      commit(repo.path, 'on feature', { 'feature.txt': 'feature\n' });

      // Operation under test: rebase feature onto main (simulating drag-rebase).
      // We are already on feature (the source branch).
      await svc.rebase('main');

      // Assert: feature is still current after rebase.
      expect(currentBranch(repo.path)).toBe('feature');

      // Assert: feature's tip parent is mainTip (the source commit was replayed on top of main).
      const newParent = runGit(repo.path, ['log', '-1', '--format=%P']).trim();
      expect(newParent).toBe(mainTip);

      // Assert: "on feature" subject is the HEAD commit; "on main" appears earlier.
      const subjects = runGit(repo.path, ['log', '--format=%s']).trim().split('\n');
      expect(subjects[0]).toBe('on feature');
      expect(subjects).toContain('on main');

      void baseCommit;
    });

    it('drag-merge: checkout target then merge --no-ff creates a merge commit on target', async () => {
      // Set up: feature diverges from main.
      commit(repo.path, 'base', { 'base.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'on feature', { 'feature.txt': 'feature\n' });
      runGit(repo.path, ['checkout', 'main']);

      // Operation under test: merge feature into main with --no-ff (simulating drag-merge).
      // We are on main (the target branch).
      await svc.merge('feature', { noFf: true });

      // Assert: main is still current after merge.
      expect(currentBranch(repo.path)).toBe('main');

      // Assert: HEAD is a merge commit (has 2 parents).
      const parents = runGit(repo.path, ['log', '-1', '--format=%P']).trim().split(/\s+/).filter(Boolean);
      expect(parents.length).toBe(2);

      // Assert: "on feature" subject appears in the merged log.
      const subjects = runGit(repo.path, ['log', '--format=%s']).trim().split('\n');
      expect(subjects).toContain('on feature');
    });
  });

  describe('abortOperation (generic)', () => {
    it('aborts a merge in progress', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left', { 'a.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'right', { 'a.txt': 'right\n' });

      await expect(svc.merge('left')).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('merge');

      await svc.abortOperation();
      expect((await svc.getOperationState()).type).toBeNull();
    });

    it('aborts a rebase in progress', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic', { 'a.txt': 'topic\n' });
      const topicTip = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main', { 'a.txt': 'main\n' });

      runGit(repo.path, ['checkout', 'topic']);
      await expect(svc.rebase('main')).rejects.toThrow();
      await svc.abortOperation();
      expect((await svc.getOperationState()).type).toBeNull();
      expect(head(repo.path)).toBe(topicTip);
    });

    it('resets a squashed merge left in the SQUASH_MSG state', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      const mainTip = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'feature work', { 'f.txt': 'f\n' });
      runGit(repo.path, ['checkout', 'main']);

      // Stage a squash merge but do not commit it.
      runGit(repo.path, ['merge', '--squash', 'feature']);
      expect((await svc.getOperationState()).type).toBe('squash');

      // abortOperation runs `reset --hard HEAD`, discarding the staged squash
      // changes and leaving HEAD untouched.
      await svc.abortOperation();
      expect(head(repo.path)).toBe(mainTip);
      expect(existsSync(join(repo.path, 'f.txt'))).toBe(false);
    });
  });
});
