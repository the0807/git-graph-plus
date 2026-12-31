import { findCurrentBranch, findLocalBranch } from '../../branch-kind';
import { LOCAL_SOURCE } from '../../source-filter';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { GitError, GitService } from '../../git-service';
import { cannotFastForward } from '../../git-error-formatter';
import { TempRepo, commit, createTempRepo, head, runGit } from './helpers';

describe('GitService integration — remote operations (local bare)', () => {
  let workRepo: TempRepo;
  let bareRepo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    workRepo = createTempRepo();
    bareRepo = createTempRepo({ bare: true });
    svc = new GitService(workRepo.path);
    // Seed local with a commit and point its origin at the bare repo.
    commit(workRepo.path, 'init', { 'a.txt': 'a\n' });
    runGit(workRepo.path, ['remote', 'add', 'origin', bareRepo.path]);
  });
  afterEach(() => {
    workRepo.cleanup();
    bareRepo.cleanup();
  });

  /** Commits on main in a second clone and pushes it to the bare remote, as
   *  another user would; returns the pushed commit. */
  function pushFromOtherClone(subject: string, files: Record<string, string>): string {
    const otherRepo = createTempRepo();
    try {
      runGit(otherRepo.path, ['remote', 'add', 'origin', bareRepo.path]);
      runGit(otherRepo.path, ['fetch', 'origin']);
      runGit(otherRepo.path, ['checkout', '-b', 'main', 'origin/main']);
      const tip = commit(otherRepo.path, subject, files);
      runGit(otherRepo.path, ['push', 'origin', 'main']);
      return tip;
    } finally {
      otherRepo.cleanup();
    }
  }

  describe('push / fetch / pull round-trip', () => {
    it('push uploads commits to bare and sets upstream', async () => {
      await svc.push('origin', 'main', { setUpstream: true });

      // The bare repo's main ref now points at our HEAD.
      const bareHead = runGit(bareRepo.path, ['rev-parse', 'refs/heads/main']).trim();
      expect(bareHead).toBe(head(workRepo.path));
    });

    it('setUpstream with createRemote publishes a branch that shares its name with a tag', async () => {
      runGit(workRepo.path, ['branch', 'feat']);
      runGit(workRepo.path, ['tag', 'feat']);

      await svc.setUpstream('feat', 'origin', 'feat', { createRemote: true });

      expect(runGit(bareRepo.path, ['rev-parse', 'refs/heads/feat']).trim()).toBe(head(workRepo.path));
      expect(runGit(workRepo.path, ['rev-parse', '--abbrev-ref', 'feat@{upstream}']).trim()).toBe('origin/feat');
    });

    it('fetch downloads new commits from another clone', async () => {
      // First push from work → bare
      await svc.push('origin', 'main', { setUpstream: true });

      // Set up a second clone, commit there, push back to bare
      const otherHead = pushFromOtherClone('from other', { 'b.txt': 'b\n' });

      // Now fetch from our service
      await svc.fetch('origin');

      // origin/main should now reference the new commit
      const refSha = runGit(workRepo.path, ['rev-parse', 'refs/remotes/origin/main']).trim();
      expect(refSha).toBe(otherHead);
    });

    it('fetch with prune removes remote-tracking refs deleted on the remote', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      // Publish a throwaway branch, fetch it, then delete it on the remote.
      runGit(workRepo.path, ['branch', 'temp']);
      runGit(workRepo.path, ['push', 'origin', 'temp']);
      await svc.fetch('origin');
      expect(() => runGit(workRepo.path, ['rev-parse', 'refs/remotes/origin/temp'])).not.toThrow();

      runGit(bareRepo.path, ['update-ref', '-d', 'refs/heads/temp']); // delete on remote
      await svc.fetch('origin', { prune: true });

      const remoteRefs = runGit(workRepo.path, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin']);
      expect(remoteRefs).not.toContain('origin/temp');
    });

    describe('all tags', () => {
      const tags = () => runGit(workRepo.path, ['tag']).split('\n').filter(Boolean);
      /** Tags a commit of `repo` that no branch has. It is made there, as git
       *  also follows a tag on a commit that is already here. */
      const tagOffBranch = (repo: TempRepo, tag: string) => {
        const hash = runGit(repo.path, ['commit-tree', 'main^{tree}', '-m', tag]).trim();
        runGit(repo.path, ['tag', tag, hash]);
      };

      it('come along from commits of no branch, and local ones survive the prune', async () => {
        await svc.push('origin', 'main');
        tagOffBranch(bareRepo, 'side');
        runGit(workRepo.path, ['tag', 'mine']);
        expect(await svc.fetch('origin', { prune: true })).toEqual({ keptTags: [] });
        expect(tags()).toEqual(['mine', 'side']);
      });

      it('one that differs from the remote is kept and named, and the rest is fetched', async () => {
        await svc.push('origin', 'main');
        const mine = head(workRepo.path);
        runGit(workRepo.path, ['tag', 'nightly']);
        tagOffBranch(bareRepo, 'nightly');
        tagOffBranch(bareRepo, 'side');
        const tip = pushFromOtherClone('from other', { 'b.txt': 'b\n' });
        for (const remote of ['origin', undefined]) {
          expect(await svc.fetch(remote), String(remote)).toEqual({ keptTags: ['nightly'] });
        }
        expect(tags()).toEqual(['nightly', 'side']);
        expect(runGit(workRepo.path, ['rev-parse', 'nightly', 'origin/main']).trim().split('\n')).toEqual([mine, tip]);
      });

      it('a remote that fails is still an error next to a tag that was kept', async () => {
        await svc.push('origin', 'main');
        runGit(workRepo.path, ['tag', 'nightly']);
        tagOffBranch(bareRepo, 'nightly');
        runGit(workRepo.path, ['remote', 'add', 'gone', join(bareRepo.path, 'missing')]);
        await expect(svc.fetch()).rejects.toThrow('missing');
      });

      it('stay out of a remote whose config says --no-tags', async () => {
        const fork = createTempRepo({ bare: true });
        try {
          await svc.push('origin', 'main');
          runGit(workRepo.path, ['remote', 'add', 'Fork', fork.path]);
          await svc.push('Fork', 'main');
          runGit(workRepo.path, ['config', 'remote.Fork.tagOpt', '--no-tags']);
          tagOffBranch(bareRepo, 'side');
          tagOffBranch(fork, 'fork-side');
          await svc.fetch('Fork');
          expect(tags()).toEqual([]);
          await svc.fetch();
          expect(tags()).toEqual(['side']);
        } finally {
          fork.cleanup();
        }
      });
    });

    it('pull --rebase replays local commits on top of fetched remote', async () => {
      await svc.push('origin', 'main', { setUpstream: true });

      // Make a divergent commit elsewhere and push it to bare
      pushFromOtherClone('upstream change', { 'upstream.txt': 'u\n' });

      // Local-only commit
      commit(workRepo.path, 'local change', { 'local.txt': 'l\n' });

      await svc.pull('origin', 'main', { rebase: true });

      // Both files should now be present on local, in a linear history
      expect(existsSync(join(workRepo.path, 'upstream.txt'))).toBe(true);
      expect(existsSync(join(workRepo.path, 'local.txt'))).toBe(true);
      const parents = runGit(workRepo.path, ['log', '-1', '--format=%P']).trim().split(/\s+/);
      expect(parents.length).toBe(1); // linear, no merge commit
    });
    it('pull --autostash holds local changes until a conflict is resolved, as git does', async () => {
      commit(workRepo.path, 'shared', { 'c.txt': 'base\n', 'd.txt': 'd\n' });
      await svc.push('origin', 'main', { setUpstream: true });
      pushFromOtherClone('theirs', { 'c.txt': 'theirs\n' });
      commit(workRepo.path, 'ours', { 'c.txt': 'ours\n' });
      writeFileSync(join(workRepo.path, 'd.txt'), 'local edit\n');

      await expect(svc.pull('origin', 'main', { rebase: true, autostash: true })).rejects.toThrow();
      // Stopped at the conflict: the uncommitted edit is set aside, not popped onto it.
      expect(readFileSync(join(workRepo.path, 'd.txt'), 'utf8')).toBe('d\n');

      writeFileSync(join(workRepo.path, 'c.txt'), 'resolved\n');
      runGit(workRepo.path, ['add', 'c.txt']);
      runGit(workRepo.path, ['-c', 'core.editor=true', 'rebase', '--continue']);
      expect(readFileSync(join(workRepo.path, 'd.txt'), 'utf8')).toBe('local edit\n');
    });

    it('pull without autostash refuses a dirty tree even when rebase.autoStash is configured', async () => {
      commit(workRepo.path, 'shared', { 'd.txt': 'd\n' });
      await svc.push('origin', 'main', { setUpstream: true });
      runGit(workRepo.path, ['config', 'rebase.autoStash', 'true']);
      writeFileSync(join(workRepo.path, 'd.txt'), 'local edit\n');
      runGit(workRepo.path, ['commit', '--allow-empty', '-m', 'local']);
      pushFromOtherClone('theirs', { 'e.txt': 'e\n' });

      await expect(svc.pull('origin', 'main', { rebase: true, autostash: false })).rejects.toThrow();
      expect(runGit(workRepo.path, ['stash', 'list']).trim()).toBe('');
    });

    it('pull without rebase merges even when pull.rebase=true is configured', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      pushFromOtherClone('upstream change', { 'upstream.txt': 'u\n' });
      commit(workRepo.path, 'local change', { 'local.txt': 'l\n' });
      runGit(workRepo.path, ['config', 'pull.rebase', 'true']);

      await svc.pull('origin', 'main', { rebase: false });

      const parents = runGit(workRepo.path, ['log', '-1', '--format=%P']).trim().split(/\s+/);
      expect(parents.length).toBe(2); // the "Merge" choice made a merge commit
    });
  });

  describe('a branch checked out in another worktree', () => {
    let path: string;
    let there: GitService;
    beforeEach(async () => {
      runGit(workRepo.path, ['push', '-q', '-u', 'origin', 'main']);
      runGit(workRepo.path, ['checkout', '-q', '-b', 'mine']);
      path = `${workRepo.path}-wt`;
      await svc.worktreeAdd(path, 'main');
      there = new GitService(path);
      // A pull there is not to rebase, or to put changes aside, because of these.
      runGit(workRepo.path, ['config', 'pull.rebase', 'true']);
      runGit(workRepo.path, ['config', 'rebase.autoStash', 'true']);
    });
    afterEach(() => rmSync(path, { recursive: true, force: true }));
    const FF = { rebase: false, autostash: false, ffOnly: true };
    const file = () => readFileSync(join(path, 'a.txt'), 'utf-8');

    it('is fast-forwarded there with its files, by a pull or to a ref fetched before; other changed files stay', async () => {
      const mine = head(workRepo.path);
      writeFileSync(join(path, 'notes.txt'), 'wip\n');
      const second = pushFromOtherClone('second', { 'a.txt': 'b\n' });
      await there.pull(undefined, undefined, FF);
      expect([runGit(path, ['rev-parse', 'HEAD']).trim(), file()]).toEqual([second, 'b\n']);

      const third = pushFromOtherClone('third', { 'a.txt': 'c\n' });
      await svc.fetch('origin');
      // What a branch that no worktree has gets, git refuses here.
      await expect(svc.fastForwardRef('main', 'refs/remotes/origin/main')).rejects.toThrow(/refusing to fetch into branch/);
      await there.merge('refs/remotes/origin/main', { ffOnly: true });
      expect([runGit(path, ['rev-parse', 'HEAD']).trim(), file()]).toEqual([third, 'c\n']);
      expect(readFileSync(join(path, 'notes.txt'), 'utf-8')).toBe('wip\n');
      expect([head(workRepo.path), runGit(workRepo.path, ['branch', '--show-current']).trim()]).toEqual([mine, 'mine']);
    });

    it('stays as it is when a changed file is in the way, or it has diverged', async () => {
      const before = runGit(path, ['rev-parse', 'HEAD']);
      pushFromOtherClone('second', { 'a.txt': 'b\n' });
      writeFileSync(join(path, 'a.txt'), 'wip\n');
      await expect(there.pull(undefined, undefined, FF)).rejects.toThrow(/would be overwritten by merge/);
      expect([runGit(path, ['rev-parse', 'HEAD']), file()]).toEqual([before, 'wip\n']);

      runGit(path, ['commit', '-qam', 'own']);
      const own = runGit(path, ['rev-parse', 'HEAD']);
      const failed = await there.pull(undefined, undefined, FF).catch((err: unknown) => err);
      expect(failed instanceof GitError && cannotFastForward(failed.stderr)).toBe(true);
      expect([runGit(path, ['rev-parse', 'HEAD']), file(), runGit(path, ['status', '--porcelain'])]).toEqual([own, 'wip\n', '']);
    });
  });

  describe('pushCommit (push up to a commit)', () => {
    it('pushes only up to the given commit, leaving later commits local', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      commit(workRepo.path, 'second', { 'b.txt': 'b\n' });
      const second = head(workRepo.path);
      commit(workRepo.path, 'third', { 'c.txt': 'c\n' });

      await svc.pushCommit(second);

      expect(runGit(bareRepo.path, ['rev-parse', 'refs/heads/main']).trim()).toBe(second);
      // Tracking ref follows, so the branch is now 1 ahead.
      expect(runGit(workRepo.path, ['rev-list', '--count', '@{upstream}..HEAD']).trim()).toBe('1');
    });
  });

  describe('pushBranch (a branch that is not checked out)', () => {
    const onRemote = (ref: string) => runGit(bareRepo.path, ['rev-parse', ref]).trim();

    it('pushes it to its upstream, whatever that is called, and leaves the current branch alone', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      const before = head(workRepo.path);
      runGit(workRepo.path, ['config', 'push.default', 'upstream']);
      runGit(workRepo.path, ['checkout', '-q', '-b', 'feature']);
      runGit(workRepo.path, ['push', '-q', '-u', 'origin', 'feature:theirs']);
      const tip = commit(workRepo.path, 'more', { 'm.txt': 'm\n' });
      runGit(workRepo.path, ['checkout', '-q', 'main']);
      commit(workRepo.path, 'local', { 'l.txt': 'l\n' });

      expect(await svc.pushBranch('feature')).toEqual({ pushed: true });
      expect([onRemote('refs/heads/theirs'), onRemote('refs/heads/main')]).toEqual([tip, before]);
    });

    it('publishes it under its new name after a rename, as a push of the current branch does', async () => {
      runGit(workRepo.path, ['branch', 'old']);
      runGit(workRepo.path, ['push', '-q', '-u', 'origin', 'old']);
      runGit(workRepo.path, ['branch', '-m', 'old', 'new']);
      await svc.pushBranch('new');
      expect(onRemote('refs/heads/new')).toBe(head(workRepo.path));
      expect(runGit(workRepo.path, ['rev-parse', '--abbrev-ref', 'new@{upstream}']).trim()).toBe('origin/old');
    });
  });

  it('pushes a new branch up to a commit, whose upstream can then be set', async () => {
    runGit(workRepo.path, ['checkout', '-q', '-b', 'fresh']);
    const upTo = commit(workRepo.path, 'second', { 'b.txt': 'b\n' });
    commit(workRepo.path, 'third', { 'c.txt': 'c\n' });
    await svc.pushCommit(upTo, 'origin');
    await svc.setUpstream('fresh', 'origin', 'fresh');
    expect(runGit(bareRepo.path, ['rev-parse', 'refs/heads/fresh']).trim()).toBe(upTo);
    expect(runGit(workRepo.path, ['rev-list', '--count', '@{upstream}..HEAD']).trim()).toBe('1');
  });

  describe('pushCurrentBranch after a rename (#97)', () => {
    function publishAndRename(remote: string, oldName: string, newName: string): void {
      runGit(workRepo.path, ['config', 'push.default', 'simple']);
      runGit(workRepo.path, ['checkout', '-b', oldName]);
      runGit(workRepo.path, ['push', '-u', remote, oldName]);
      runGit(workRepo.path, ['branch', '-m', oldName, newName]);
      commit(workRepo.path, 'after rename', { 'r.txt': 'r\n' });
    }

    it('publishes under the new name, and again later, leaving the upstream as it is', async () => {
      publishAndRename('origin', 'feature', 'feature-renamed');
      // Sanity: the bare push the modal used to send is refused by git.
      expect(() => runGit(workRepo.path, ['push'])).toThrow();

      await svc.pushCurrentBranch();

      expect(runGit(bareRepo.path, ['rev-parse', 'refs/heads/feature-renamed']).trim()).toBe(head(workRepo.path));
      expect(runGit(workRepo.path, ['rev-parse', '--abbrev-ref', '@{upstream}']).trim()).toBe('origin/feature');
      commit(workRepo.path, 'next', { 'n.txt': 'n\n' });
      await svc.pushCurrentBranch();
      expect(runGit(bareRepo.path, ['rev-parse', 'refs/heads/feature-renamed']).trim()).toBe(head(workRepo.path));
    });

    it('handles a remote whose name contains a slash', async () => {
      runGit(workRepo.path, ['remote', 'add', 'team/fork', bareRepo.path]);
      publishAndRename('team/fork', 'feature', 'renamed');

      await svc.pushCurrentBranch();

      expect(runGit(bareRepo.path, ['rev-parse', 'refs/heads/renamed']).trim()).toBe(head(workRepo.path));
      expect(runGit(workRepo.path, ['rev-parse', '--abbrev-ref', '@{upstream}']).trim()).toBe('team/fork/feature');
    });

    it('keeps pushing to the old upstream when push.default=upstream', async () => {
      publishAndRename('origin', 'feature', 'renamed');
      runGit(workRepo.path, ['config', 'push.default', 'upstream']);

      await svc.pushCurrentBranch();

      expect(runGit(bareRepo.path, ['rev-parse', 'refs/heads/feature']).trim()).toBe(head(workRepo.path));
      expect(() => runGit(bareRepo.path, ['rev-parse', '--verify', 'refs/heads/renamed'])).toThrow();
    });
  });

  it('says where a push goes when the upstream has another name, and sends it there from any branch', async () => {
    await svc.push('origin', 'main', { setUpstream: true });
    const shared = head(workRepo.path);
    runGit(workRepo.path, ['checkout', '-q', '-b', 'topic', '--track', 'origin/main']);
    const tip = commit(workRepo.path, 'work', { 'w.txt': 'w\n' });
    runGit(workRepo.path, ['checkout', '-q', 'main']);
    const targetWith = async (pushDefault: string) => {
      runGit(workRepo.path, ['config', 'push.default', pushDefault]);
      svc = new GitService(workRepo.path);
      return findLocalBranch(await svc.branches(), 'topic')?.pushTarget;
    };
    const onRemote = (name: string) => runGit(bareRepo.path, ['rev-parse', `refs/heads/${name}`]).trim();

    expect(await targetWith('simple')).toBeUndefined();
    expect(await targetWith('current')).toBe('origin/topic');
    await svc.pushBranch('topic');
    expect([onRemote('topic'), onRemote('main')]).toEqual([tip, shared]);
    expect(await targetWith('upstream')).toBe('origin/main');
    await svc.pushBranch('topic');
    expect(onRemote('main')).toBe(tip);
  });

  // `git checkout -b feat --track feature/x`: the upstream is no remote branch.
  it('a branch that tracks a local one is pushed to the remote, not into that branch', async () => {
    await svc.push('origin', 'main', { setUpstream: true });
    runGit(workRepo.path, ['branch', 'feature/x']);
    const untouched = head(workRepo.path);
    runGit(workRepo.path, ['checkout', '-b', 'feat', '--track', 'feature/x']);
    const pushed = () => runGit(bareRepo.path, ['rev-parse', 'refs/heads/feat']).trim();

    const first = commit(workRepo.path, 'one', { '1.txt': '1\n' });
    svc = new GitService(workRepo.path);
    await svc.pushCurrentBranch();
    expect(pushed()).toBe(first);

    const second = commit(workRepo.path, 'two', { '2.txt': '2\n' });
    svc.invalidateReads();
    await svc.pushCommit(second);
    expect(pushed()).toBe(second);

    const third = commit(workRepo.path, 'three', { '3.txt': '3\n' });
    runGit(workRepo.path, ['checkout', 'main']);
    svc.invalidateReads();
    await svc.pushBranch('feat');
    expect(pushed()).toBe(third);

    expect(runGit(workRepo.path, ['rev-parse', 'feature/x']).trim()).toBe(untouched);
    expect(runGit(workRepo.path, ['rev-parse', '--symbolic-full-name', 'feat@{upstream}']).trim()).toBe('refs/heads/feature/x');
  });

  // Fork workflow: the branch tracks the upstream repo, pushes go to the fork.
  describe('a push remote other than the upstream', () => {
    let fork: TempRepo;
    let forked: string;

    beforeEach(async () => {
      fork = createTempRepo({ bare: true });
      await svc.push('origin', 'main', { setUpstream: true });
      forked = runGit(bareRepo.path, ['rev-parse', 'refs/heads/main']).trim();
      runGit(workRepo.path, ['remote', 'add', 'fork', fork.path]);
      runGit(workRepo.path, ['config', 'push.default', 'simple']);
      runGit(workRepo.path, ['checkout', '-b', 'feature', '--track', 'origin/main']);
      commit(workRepo.path, 'work', { 'w.txt': 'w\n' });
    });
    afterEach(() => fork.cleanup());

    it.each(['remote.pushDefault', 'branch.feature.pushRemote'])('pushCurrentBranch and pushCommit go to the one %s names, under the own name', async (key) => {
      runGit(workRepo.path, ['config', key, 'fork']);
      svc = new GitService(workRepo.path);
      expect(findCurrentBranch(await svc.branches())?.pushRemote).toBe('fork');

      await svc.pushCurrentBranch();
      expect(runGit(fork.path, ['rev-parse', 'refs/heads/feature']).trim()).toBe(head(workRepo.path));
      const next = commit(workRepo.path, 'next', { 'n.txt': 'n\n' });
      svc.invalidateReads();
      await svc.pushCommit(next);
      expect(runGit(fork.path, ['rev-parse', 'refs/heads/feature']).trim()).toBe(next);

      // The upstream repo got nothing and is still what the branch tracks.
      expect(runGit(bareRepo.path, ['for-each-ref', '--format=%(refname) %(objectname)']).trim()).toBe(`refs/heads/main ${forked}`);
      expect(runGit(workRepo.path, ['rev-parse', '--abbrev-ref', '@{upstream}']).trim()).toBe('origin/main');
    });
  });

  describe('tag push / delete', () => {
    it('pushTag and deleteRemoteTag act on the given remote, or on origin when none is given', async () => {
      runGit(workRepo.path, ['tag', 'v1.0']);
      const remoteTags = () => runGit(bareRepo.path, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/tags']).trim();
      for (const remote of ['origin', undefined]) {
        await svc.pushTag('v1.0', remote);
        expect(remoteTags()).toBe(`refs/tags/v1.0 ${head(workRepo.path)}`);
        await svc.deleteRemoteTag('v1.0', remote);
        expect(remoteTags()).toBe('');
      }
    });

    it('deleteRemoteBranch removes the branch when the remote has a tag of the same name', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      runGit(workRepo.path, ['branch', 'v2']);
      await svc.push('origin', 'v2');
      runGit(workRepo.path, ['tag', 'v2']);
      await svc.pushTag('v2', 'origin');

      await svc.deleteRemoteBranch('v2', 'origin');
      expect(runGit(bareRepo.path, ['for-each-ref', '--format=%(refname)', 'refs/heads/v2', 'refs/tags/v2']).trim())
        .toBe('refs/tags/v2');
    });

    it('pushAllTags uploads every local tag', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      runGit(workRepo.path, ['tag', 'v0.1']);
      runGit(workRepo.path, ['tag', 'v0.2']);

      await svc.pushAllTags('origin');
      const remoteTags = runGit(bareRepo.path, ['for-each-ref', '--format=%(refname:short)', 'refs/tags']).trim();
      expect(remoteTags).toContain('v0.1');
      expect(remoteTags).toContain('v0.2');
    });

    it('pushTagToAllRemotes and deleteTagFromAllRemotes reach every configured remote', async () => {
      const mirror = createTempRepo({ bare: true });
      try {
        runGit(workRepo.path, ['remote', 'add', 'mirror', mirror.path]);
        runGit(workRepo.path, ['tag', 'v4.0']);
        await svc.pushTagToAllRemotes('v4.0');
        const tip = head(workRepo.path);
        expect(runGit(bareRepo.path, ['rev-parse', 'refs/tags/v4.0']).trim()).toBe(tip);
        expect(runGit(mirror.path, ['rev-parse', 'refs/tags/v4.0']).trim()).toBe(tip);

        await svc.deleteTagFromAllRemotes('v4.0');

        expect(runGit(bareRepo.path, ['for-each-ref', 'refs/tags']).trim()).not.toContain('v4.0');
        expect(runGit(mirror.path, ['for-each-ref', 'refs/tags']).trim()).not.toContain('v4.0');
      } finally {
        mirror.cleanup();
      }
    });

    it('deleteTagFromAllRemotes skips remotes that do not have the tag', async () => {
      const mirror = createTempRepo({ bare: true });
      try {
        runGit(workRepo.path, ['remote', 'add', 'mirror', mirror.path]);
        runGit(workRepo.path, ['tag', 'v5.0']);
        // Push the tag to origin only; mirror never receives it.
        await svc.pushTag('v5.0', 'origin');

        // Must not throw even though mirror has no such tag.
        await expect(svc.deleteTagFromAllRemotes('v5.0')).resolves.toBeUndefined();

        expect(runGit(bareRepo.path, ['for-each-ref', 'refs/tags']).trim()).not.toContain('v5.0');
      } finally {
        mirror.cleanup();
      }
    });
  });

  describe('deleteRemoteBranch', () => {
    it('removes the branch from the given remote, or from origin when none is given', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      for (const remote of ['origin', undefined]) {
        runGit(workRepo.path, ['push', 'origin', 'main:refs/heads/feature']);
        await svc.deleteRemoteBranch('feature', remote);
        expect(runGit(bareRepo.path, ['for-each-ref', '--format=%(refname)', 'refs/heads']).trim()).toBe('refs/heads/main');
      }
    });
  });

  describe('setUpstream', () => {
    it('configures upstream tracking', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      runGit(workRepo.path, ['checkout', '-b', 'topic']);
      // push topic without -u first so we can test setUpstream() afterwards
      runGit(workRepo.path, ['push', 'origin', 'topic']);

      await svc.setUpstream('topic', 'origin', 'topic');

      const upstream = runGit(workRepo.path, ['rev-parse', '--abbrev-ref', 'topic@{upstream}']).trim();
      expect(upstream).toBe('origin/topic');
    });

    it('with createRemote: pushes a branch that does not yet exist on the remote', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      runGit(workRepo.path, ['checkout', '-b', 'fresh-topic']);
      commit(workRepo.path, 'fresh', { 'fresh.txt': 'f\n' });

      // fresh-topic does NOT yet exist on origin. createRemote should push it.
      await svc.setUpstream('fresh-topic', 'origin', 'fresh-topic', { createRemote: true });

      // The bare repo should now have refs/heads/fresh-topic at our local tip.
      const remoteSha = runGit(bareRepo.path, ['rev-parse', 'refs/heads/fresh-topic']).trim();
      expect(remoteSha).toBe(head(workRepo.path));
      // And upstream tracking should be set.
      const upstream = runGit(workRepo.path, ['rev-parse', '--abbrev-ref', 'fresh-topic@{upstream}']).trim();
      expect(upstream).toBe('origin/fresh-topic');
    });
  });

  describe('log remoteFilter', () => {
    it('excludes remote-only commits with the "local" filter but includes them for the remote', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      // A second clone advances origin/main with a commit that is NOT local.
      pushFromOtherClone('remote-only', { 'r.txt': 'r\n' });
      await svc.fetch('origin'); // origin/main now ahead of local main

      const localOnly = (await svc.log({ remoteFilter: [LOCAL_SOURCE] })).map(c => c.subject);
      expect(localOnly).not.toContain('remote-only');

      const withRemote = (await svc.log({ remoteFilter: ['origin'] })).map(c => c.subject);
      expect(withRemote).toContain('remote-only');
    });

    it('counts a detached HEAD as local, also in a repository without a commit', async () => {
      await svc.push('origin', 'main', { setUpstream: true });
      runGit(workRepo.path, ['checkout', '-q', '--detach']);
      commit(workRepo.path, 'detached-only', { 'd.txt': 'd\n' });
      const subjects = async (source: string) => (await svc.log({ remoteFilter: [source] })).map(c => c.subject);
      expect(await subjects(LOCAL_SOURCE)).toContain('detached-only');
      expect(await subjects('origin')).not.toContain('detached-only');

      const empty = createTempRepo();
      try {
        expect(await new GitService(empty.path).log({ remoteFilter: [LOCAL_SOURCE] })).toEqual([]);
      } finally {
        empty.cleanup();
      }
    });
  });
});

describe('GitService integration — worktrees', () => {
  let mainRepo: TempRepo;
  let svc: GitService;
  let extraPaths: string[] = [];

  beforeEach(() => {
    mainRepo = createTempRepo();
    svc = new GitService(mainRepo.path);
    commit(mainRepo.path, 'init', { 'a.txt': 'a\n' });
    extraPaths = [];
  });
  afterEach(() => {
    // Worktrees living outside mainRepo.path need explicit cleanup.
    for (const p of extraPaths) {
      try { rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    mainRepo.cleanup();
  });

  function siblingPath(name: string): string {
    // place the worktree as a sibling of the main repo so it's still cleaned up
    // by the harness's tmpdir teardown but doesn't sit inside the repo itself.
    const p = `${mainRepo.path}-${name}`;
    extraPaths.push(p);
    return p;
  }

  describe('worktreeList', () => {
    it('returns the main worktree initially', async () => {
      const list = await svc.worktreeList();
      expect(list.length).toBe(1);
      expect(list[0].isMain).toBe(true);
    });

    // Windows doesn't allow a newline in a file name.
    it.skipIf(process.platform === 'win32')('keeps a worktree path that holds a newline whole', async () => {
      const wtPath = siblingPath('line\nbreak');
      runGit(mainRepo.path, ['worktree', 'add', '-b', 'nl', wtPath]);
      const list = await svc.worktreeList();
      expect(list.map(w => w.branch)).toEqual(['main', 'nl']);
      // git prints the real path (macOS: /private/var/... for /var/...).
      expect(list[1].path.endsWith(`-line\nbreak`)).toBe(true);
    });
  });

  describe('worktreeAdd / worktreeRemove', () => {
    it('adds a new worktree on a new branch, and removes it', async () => {
      const wtPath = siblingPath('wt1');
      await svc.worktreeAdd(wtPath, undefined, 'feature-wt');

      const list = await svc.worktreeList();
      expect(list.length).toBe(2);
      const newWt = list.find(w => !w.isMain);
      expect(newWt).toBeDefined();
      expect(newWt?.branch).toContain('feature-wt');
      expect(existsSync(wtPath)).toBe(true);

      // Branch is now reported by branches()
      const branchNames = (await svc.branches()).map(b => b.name);
      expect(branchNames).toContain('feature-wt');

      await svc.worktreeRemove(wtPath);
      expect((await svc.worktreeList()).length).toBe(1);
      expect(existsSync(wtPath)).toBe(false);
    });

    it('adds a detached worktree at a commit and reports detached:true', async () => {
      const wtPath = siblingPath('wt-detached');
      // Passing a commit (not a new branch) checks it out detached.
      await svc.worktreeAdd(wtPath, head(mainRepo.path));

      const detached = (await svc.worktreeList()).find(w => !w.isMain);
      expect(detached).toBeDefined();
      expect(detached!.detached).toBe(true);
      expect(detached!.branch).toBe('');
    });

    it('worktreeRemove with force succeeds even when the worktree is dirty', async () => {
      const wtPath = siblingPath('wt-dirty');
      await svc.worktreeAdd(wtPath, undefined, 'dirty-branch');

      // Dirty the worktree so non-force remove would be rejected by git.
      writeFileSync(`${wtPath}/junk.txt`, 'uncommitted\n');

      await svc.worktreeRemove(wtPath, true);

      expect(existsSync(wtPath)).toBe(false);
      const list = await svc.worktreeList();
      expect(list.length).toBe(1);
    });

    it('worktreePrune cleans up missing worktree metadata', async () => {
      const wtPath = siblingPath('wt3');
      await svc.worktreeAdd(wtPath, undefined, 'feature-wt');

      // Delete the worktree directory out from under git, then prune.
      rmSync(wtPath, { recursive: true, force: true });
      await svc.worktreePrune();

      const list = await svc.worktreeList();
      expect(list.length).toBe(1); // only main remains
    });
  });
});
