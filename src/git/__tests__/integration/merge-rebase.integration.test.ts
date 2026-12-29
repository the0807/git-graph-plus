import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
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

  // Not made here, but a tag of a branch's name comes in with a fetch or a
  // terminal, and git reads the short name as the tag.
  describe('a branch and a tag of one name', () => {
    beforeEach(() => {
      commit(repo.path, 'init');
      runGit(repo.path, ['tag', 'feat']);
      runGit(repo.path, ['checkout', '-b', 'feat']);
      commit(repo.path, 'on feat', { 'feat.txt': 'x\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'on main', { 'main.txt': 'x\n' });
    });
    const subject = (ref = 'HEAD') => runGit(repo.path, ['log', '-1', '--format=%s', ref]).trim();
    const has = (file: string) => existsSync(join(repo.path, file));

    it('merges the one asked for', async () => {
      expect(await svc.merge('refs/tags/feat')).toBe('merged');
      expect(has('feat.txt')).toBe(false);
      await svc.merge('refs/heads/feat');
      expect(has('feat.txt')).toBe(true);
    });

    it('squashes the branch', async () => {
      expect(await svc.merge('refs/heads/feat', { squash: true })).toBe('merged');
      expect(has('feat.txt')).toBe(true);
    });

    it('rebases onto the branch', async () => {
      await svc.rebase('refs/heads/feat');
      expect(has('feat.txt')).toBe(true);
    });

    it('starts a branch or a worktree at the branch', async () => {
      await svc.createBranch('a', 'refs/heads/feat');
      expect(subject('a')).toBe('on feat');
      await svc.createAndCheckoutBranch('b', 'refs/heads/feat');
      expect(subject()).toBe('on feat');
    });
  });

  it('names a merged branch, remote branch or tag in the merge commit as git does for its short name', async () => {
    commit(repo.path, 'init');
    const merged: string[] = [];
    for (const [full, short] of [['refs/heads/topic', 'topic'], ['refs/remotes/origin/up', 'origin/up'], ['refs/tags/v1', 'v1']]) {
      runGit(repo.path, ['checkout', '--detach', 'main']);
      commit(repo.path, `for ${short}`, { [`${short.replace('/', '-')}.txt`]: 'x\n' });
      runGit(repo.path, ['update-ref', full, 'HEAD']);
      runGit(repo.path, ['checkout', 'main']);
      await svc.merge(full, { noFf: true });
      merged.push(runGit(repo.path, ['log', '-1', '--format=%s']).trim());
    }
    expect(merged).toEqual(["Merge branch 'topic'", "Merge remote-tracking branch 'origin/up'", "Merge tag 'v1'"]);
  });

  describe('the message of a --no-ff merge', () => {
    const body = () => runGit(repo.path, ['log', '-1', '--format=%B']).trimEnd();
    /** `topic` and main, diverged; both change a.txt when they are to conflict. */
    function diverge(conflicting = false) {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-q', '-b', 'topic']);
      commit(repo.path, 'on topic', { [conflicting ? 'a.txt' : 'b.txt']: 'topic\n' });
      runGit(repo.path, ['checkout', '-q', 'main']);
      commit(repo.path, 'on main', { [conflicting ? 'a.txt' : 'c.txt']: 'main\n' });
    }
    const MESSAGE = 'Release 1.0\n\n# Added\n- a thing\n\n# Changed\n- another';

    it.each([
      ['a branch', 'refs/heads/topic', 'main', 'false'],
      ['a branch, into one other than main', 'refs/heads/topic', 'dev', 'false'],
      ['a branch, with merge.log', 'refs/heads/topic', 'main', 'true'],
      ['a branch a tag shares its name with', 'refs/heads/both', 'main', 'true'],
      ['a remote branch', 'refs/remotes/origin/up', 'main', 'true'],
      ['a tag', 'refs/tags/light', 'main', 'true'],
      ['an annotated tag', 'refs/tags/noted', 'main', 'true'],
      ['a commit', 'hash', 'main', 'true'],
    ])('noFfMergeMessage is what git writes for %s', async (_what, ref, into, log) => {
      diverge();
      for (const name of ['refs/heads/both', 'refs/tags/both', 'refs/tags/light', 'refs/remotes/origin/up']) {
        runGit(repo.path, ['update-ref', name, 'topic']);
      }
      runGit(repo.path, ['tag', '-a', 'noted', '-m', 'Notes of the tag', 'topic']);
      if (into !== 'main') runGit(repo.path, ['checkout', '-q', '-b', into]);
      runGit(repo.path, ['config', 'merge.log', log]);
      const source = ref === 'hash' ? runGit(repo.path, ['rev-parse', 'topic']).trim() : ref;

      const ours = await svc.noFfMergeMessage(source);
      await svc.merge(source, { noFf: true });
      expect(ours).not.toBe('');
      expect(ours).toBe(body());
    });

    it('is the one given, with its # lines, whatever commit.cleanup and merge.log say', async () => {
      diverge();
      runGit(repo.path, ['config', 'commit.cleanup', 'strip']);
      runGit(repo.path, ['config', 'merge.log', 'true']);
      await svc.merge('refs/heads/topic', { noFf: true, message: MESSAGE });
      expect(body()).toBe(MESSAGE);
      expect(runGit(repo.path, ['log', '-1', '--format=%P']).trim().split(' ')).toHaveLength(2);
    });

    it('keeps its # lines, without git\'s conflict list, when a conflict is resolved first', async () => {
      diverge(true);
      await expect(svc.merge('refs/heads/topic', { noFf: true, message: MESSAGE })).rejects.toThrow();
      writeFile(repo.path, 'a.txt', 'both\n');
      await svc.continueOperation();
      expect(body()).toBe(MESSAGE);
      expect(runGit(repo.path, ['log', '-1', '--format=%P']).trim().split(' ')).toHaveLength(2);
      expect((await svc.getOperationState()).type).toBeNull();
    });
  });

  describe('merge', () => {
    it('fast-forwards when target is ahead of HEAD', async () => {
      const { mainTip } = seedBranches(repo.path);
      // topic branches off main's tip, so main can fast-forward to it.
      runGit(repo.path, ['checkout', '-b', 'topic', mainTip]);
      commit(repo.path, 'topic-only');
      const topicTip = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);

      await svc.merge('topic');
      expect(head(repo.path)).toBe(topicTip);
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

      await svc.abortOperation();
      const cleared = await svc.getOperationState();
      expect(cleared.type).toBeNull();
    });

    it('squash merge makes one single-parent commit with the message given', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      const base = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic 1', { 'b.txt': 'b\n' });
      commit(repo.path, 'topic 2', { 'c.txt': 'c\n' });
      runGit(repo.path, ['checkout', 'main']);

      await svc.merge('topic', { squash: true, message: 'Add b\n\nsquashed from topic' });
      expect(runGit(repo.path, ['log', '-1', '--format=%B']).trim()).toBe('Add b\n\nsquashed from topic');
      expect(runGit(repo.path, ['log', '-1', '--format=%P']).trim()).toBe(base);
      expect(runGit(repo.path, ['show', '--name-only', '--format=', 'HEAD']).trim().split('\n')).toEqual(['b.txt', 'c.txt']);
    });

    describe('a squash message, when the squash is finished with continue', () => {
      const body = () => runGit(repo.path, ['log', '-1', '--format=%B']).trimEnd();
      beforeEach(() => {
        commit(repo.path, 'init', { 'a.txt': 'a\n' });
        runGit(repo.path, ['checkout', '-q', '-b', 'topic']);
        commit(repo.path, 'on topic', { 'a.txt': 'topic\n' });
        runGit(repo.path, ['checkout', '-q', 'main']);
      });

      it('is kept over a conflict, with its # lines and without git\'s conflict list', async () => {
        commit(repo.path, 'on main', { 'a.txt': 'main\n' });
        const message = 'Release 1.0\n\n# Added\n- a thing';
        await expect(svc.merge('topic', { squash: true, message })).rejects.toThrow();
        expect((await svc.getOperationState()).type).toBe('squash');
        writeFile(repo.path, 'a.txt', 'both\n');
        await svc.continueOperation();
        expect(body()).toBe(message);
        expect((await svc.getOperationState()).type).toBeNull();
      });

      it('is kept when the commit itself failed', async () => {
        const hook = join(repo.path, '.git', 'hooks', 'pre-commit');
        mkdirSync(dirname(hook), { recursive: true });
        writeFileSync(hook, '#!/bin/sh\necho refused by a hook >&2\nexit 1\n', { mode: 0o755 });
        await expect(svc.merge('topic', { squash: true, message: 'Mine' })).rejects.toThrow('refused by a hook');
        rmSync(hook);
        await svc.continueOperation();
        expect(body()).toBe('Mine');
      });

      it('is not left behind by a merge git refused to start', async () => {
        writeFile(repo.path, 'a.txt', 'local edit\n');
        await expect(svc.merge('topic', { squash: true, message: 'Mine' })).rejects.toThrow();
        expect((await svc.getOperationState()).type).toBeNull();
      });
    });

    it('squash merge of a branch already merged makes no commit and reports up-to-date', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic 1', { 'b.txt': 'b\n' });
      runGit(repo.path, ['checkout', 'main']);
      runGit(repo.path, ['merge', 'topic']);
      const tip = runGit(repo.path, ['rev-parse', 'HEAD']).trim();

      await expect(svc.merge('topic', { squash: true })).resolves.toBe('up-to-date');
      expect(runGit(repo.path, ['rev-parse', 'HEAD']).trim()).toBe(tip);
    });

    it('merge reports merged when it makes a commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic 1', { 'b.txt': 'b\n' });
      runGit(repo.path, ['checkout', 'main']);
      await expect(svc.merge('topic', { squash: true })).resolves.toBe('merged');
    });

    it.each(['false', 'only'])('squashes a diverged branch with merge.ff=%s in the config', async (ff) => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-q', '-b', 'topic']);
      commit(repo.path, 'topic', { 't.txt': 't\n' });
      runGit(repo.path, ['checkout', '-q', 'main']);
      commit(repo.path, 'main', { 'm.txt': 'm\n' });
      runGit(repo.path, ['config', 'merge.ff', ff]);

      await expect(svc.merge('topic', { squash: true, message: 'squashed' })).resolves.toBe('merged');
      expect(runGit(repo.path, ['log', '-1', '--format=%s %P']).trim().split(' ')).toHaveLength(2);
    });

    it.each(['ahead', 'already merged'])('refuses to squash a branch that is %s over staged changes, which the commit would take in', async (where) => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-q', '-b', 'topic']);
      if (where === 'ahead') commit(repo.path, 'topic', { 't.txt': 't\n' });
      runGit(repo.path, ['checkout', '-q', 'main']);
      const before = runGit(repo.path, ['rev-parse', 'HEAD']);
      writeFileSync(join(repo.path, 'mine.txt'), 'wip\n');
      runGit(repo.path, ['add', 'mine.txt']);

      await expect(svc.merge('topic', { squash: true, message: 'squashed' })).rejects.toMatchObject({ reason: 'staged-before-squash' });
      expect(runGit(repo.path, ['rev-parse', 'HEAD'])).toBe(before);
      expect(runGit(repo.path, ['diff', '--cached', '--name-only']).trim()).toBe('mine.txt');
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
        const { commits, total } = await svc.commitRange({ kind: 'between', from: 'HEAD', to: 'topic' }, { limit: 2 });
        expect(commits.map(c => c.subject)).toEqual(['topic 3', 'topic 2']);
        expect(total).toBe(3);
        await expect(svc.commitRange({ kind: 'between', from: 'HEAD', to: '--all' })).rejects.toThrow();
      });

      it('goes on after the last one listed, and starts again when a ref moved', async () => {
        const range = { kind: 'between', from: 'HEAD', to: 'topic' } as const;
        const first = await svc.commitRange(range, { limit: 2 });
        const after = { hash: first.commits[1].hash, count: 2 };
        const next = await svc.commitRange(range, { after, limit: 2 });
        expect([next.commits.map(c => c.subject), next.total, next.restarted]).toEqual([['topic 1'], 3, undefined]);

        runGit(repo.path, ['checkout', 'topic']);
        commit(repo.path, 'topic 4', { 'f.txt': 'f\n' });
        runGit(repo.path, ['checkout', 'main']);
        const moved = await svc.commitRange(range, { after, limit: 2 });
        expect([moved.commits.map(c => c.subject), moved.total, moved.restarted]).toEqual([['topic 4', 'topic 3'], 4, true]);
      });

      it('notOnRemote: the commits no ref of the remote has', async () => {
        runGit(repo.path, ['update-ref', 'refs/remotes/fork/old', 'topic~2']);
        runGit(repo.path, ['update-ref', 'refs/remotes/other/all', 'topic']);
        const { commits, total } = await svc.commitRange({ kind: 'notOnRemote', remote: 'fork', to: 'topic' });
        expect(commits.map(c => c.subject)).toEqual(['topic 3', 'topic 2']);
        expect(total).toBe(2);
      });

      it('onlyOn: what is on no other branch or tag, nor on HEAD', async () => {
        const only = async (...refs: string[]) => (await svc.commitRange({ kind: 'onlyOn', refs })).commits.map(c => c.subject);
        const [local, pushed] = ['refs/heads/topic', 'refs/remotes/origin/topic'];
        expect(await only(local)).toEqual(['topic 3', 'topic 2', 'topic 1']);
        runGit(repo.path, ['tag', 'v1', 'topic~2']);
        expect(await only(local)).toEqual(['topic 3', 'topic 2']);
        // Pushed: lost only when the remote branch goes too, whatever the remote's HEAD says.
        runGit(repo.path, ['update-ref', pushed, 'topic']);
        runGit(repo.path, ['symbolic-ref', 'refs/remotes/origin/HEAD', pushed]);
        expect(await only(local)).toEqual([]);
        expect(await only(local, pushed)).toEqual(['topic 3', 'topic 2']);
        // A stash or a prefetch doesn't keep them where the user sees them.
        runGit(repo.path, ['update-ref', 'refs/prefetch/remotes/origin/topic', 'topic']);
        runGit(repo.path, ['update-ref', 'refs/stash', 'topic']);
        expect(await only(local, pushed)).toEqual(['topic 3', 'topic 2']);
        runGit(repo.path, ['checkout', '--detach', 'topic~1']);
        expect(await only(local, pushed)).toEqual(['topic 3']);
        // A HEAD without a commit is no error.
        runGit(repo.path, ['checkout', '--orphan', 'fresh']);
        expect(await only(local, pushed)).toEqual(['topic 3', 'topic 2']);
        await expect(only('--all')).rejects.toThrow();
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
  });

  describe('rebase', () => {
    it('replays HEAD onto target', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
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
    });

    it('abortOperation restores a conflicted rebase', async () => {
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

      await svc.abortOperation();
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

      writeFileSync(join(repo.path, 'a.txt'), 'resolved\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('resolved\n');
    });

    it('skips cherry-picked commits that end up empty, and applies the rest', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      const one = commit(repo.path, 'one', { 'a.txt': 'feature\n' });
      const dup = commit(repo.path, 'already there', { 'b.txt': 'b\n' });
      const last = commit(repo.path, 'last', { 'c.txt': 'c\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n', 'b.txt': 'b\n' });

      await expect(svc.cherryPick([one, dup, last])).rejects.toThrow();
      writeFileSync(join(repo.path, 'a.txt'), 'main\n'); // keep ours: nothing left of `one`
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(runGit(repo.path, ['log', '-2', '--format=%s']).trim().split('\n')).toEqual(['last', 'main edit']);
    });

    it('finishes a revert that ends up empty', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'change', { 'a.txt': 'two\n' });
      const tip = commit(repo.path, 'further change', { 'a.txt': 'three\n' });

      await expect(svc.revert(target)).rejects.toThrow();
      writeFileSync(join(repo.path, 'a.txt'), 'three\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(runGit(repo.path, ['rev-parse', 'HEAD']).trim()).toBe(tip);
    });

    it('finalizes a revert after the conflict is resolved', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'change', { 'a.txt': 'two\n' });
      commit(repo.path, 'further change', { 'a.txt': 'three\n' });

      await expect(svc.revert(target)).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('revert');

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

      writeFileSync(join(repo.path, 'a.txt'), 'resolved\n');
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

    it.each(['merge', 'squash'] as const)("leaves git's conflict comments out of the %s commit's message", async (kind) => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left', { 'a.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'right', { 'a.txt': 'right\n' });

      expect(() => runGit(repo.path, ['merge', ...(kind === 'squash' ? ['--squash'] : []), 'left'])).toThrow();
      expect((await svc.getOperationState()).type).toBe(kind);
      writeFileSync(join(repo.path, 'a.txt'), 'merged\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      const message = runGit(repo.path, ['log', '-1', '--format=%B']);
      expect(message).toContain(kind === 'squash' ? 'Squashed commit of the following' : "Merge branch 'left'");
      expect(message).not.toContain('#');
    });

    it('stages only the conflicted files, not unrelated untracked ones', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left', { 'a.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'right', { 'a.txt': 'right\n' });

      await expect(svc.merge('left')).rejects.toThrow();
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
      writeFileSync(join(repo.path, name), 'merged\n');
      await svc.continueOperation();

      expect((await svc.getOperationState()).type).toBeNull();
    });

    it('aborting a squash keeps unrelated local edits', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n', 'u.txt': 'u\n' });
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'feature work', { 'f.txt': 'f\n' });
      runGit(repo.path, ['checkout', 'main']);
      writeFileSync(join(repo.path, 'u.txt'), 'local edit\n');

      runGit(repo.path, ['merge', '--squash', 'feature']);
      expect((await svc.getOperationState()).type).toBe('squash');
      await svc.abortOperation();

      expect((await svc.getOperationState()).type).toBeNull();
      expect(existsSync(join(repo.path, 'f.txt'))).toBe(false);
      expect(readFileSync(join(repo.path, 'u.txt'), 'utf-8')).toBe('local edit\n');
    });
  });

  describe('abortOperation (generic)', () => {
    it('resets a squashed merge left in the SQUASH_MSG state', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      const mainTip = head(repo.path);
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'feature work', { 'f.txt': 'f\n' });
      runGit(repo.path, ['checkout', 'main']);

      // Stage a squash merge but do not commit it.
      runGit(repo.path, ['merge', '--squash', 'feature']);
      expect((await svc.getOperationState()).type).toBe('squash');

      // abortOperation runs `reset --merge HEAD`, discarding the staged squash
      // changes and leaving HEAD untouched.
      await svc.abortOperation();
      expect(head(repo.path)).toBe(mainTip);
      expect(existsSync(join(repo.path, 'f.txt'))).toBe(false);
    });
  });
});
