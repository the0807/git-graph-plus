import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { writeFileSync, existsSync, rmSync, mkdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, currentBranch, head, runGit } from './helpers';
import { UNCOMMITTED_HASH } from '../../uncommitted';

describe('GitService integration — state mutations', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  describe('branch lifecycle', () => {
    it('existingRefs keeps only the names that still resolve, in order', async () => {
      commit(repo.path, 'init');
      await svc.createBranch('kept');
      await svc.createBranch('gone');
      await svc.deleteBranch('gone');
      expect(await svc.existingRefs(['refs/heads/kept', 'gone', 'kept', 'refs/heads/gone'])).toEqual(['refs/heads/kept', 'kept']);
    });

    it('commitHashes gives the commits refs name, an annotated tag\'s too', async () => {
      const first = commit(repo.path, 'first');
      await svc.createTag('v1', 'HEAD', 'message');
      const second = commit(repo.path, 'second');
      expect(await svc.commitHashes(['refs/tags/v1', 'gone', 'HEAD', second.slice(0, 8)])).toEqual([first, second, second]);
    });

    it('createBranch starts at HEAD, or at the given commit', async () => {
      const first = commit(repo.path, 'first');
      const second = commit(repo.path, 'second');
      await svc.createBranch('from-head');
      await svc.createBranch('old-base', first);
      expect(runGit(repo.path, ['rev-parse', 'from-head', 'old-base']).trim().split('\n')).toEqual([second, first]);
    });

    it('createAndCheckoutBranch switches HEAD', async () => {
      commit(repo.path, 'init');
      await svc.createAndCheckoutBranch('new-branch');
      expect(currentBranch(repo.path)).toBe('new-branch');
    });

    it('createAndCheckoutBranch sets --track when start point is a remote branch', async () => {
      commit(repo.path, 'init');
      // Fake a remote tracking ref so isRemoteBranch('origin/main') returns true.
      runGit(repo.path, ['remote', 'add', 'origin', 'https://example.com/r.git']);
      runGit(repo.path, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);

      await svc.createAndCheckoutBranch('local-of-remote', 'origin/main');
      // The new branch should now track origin/main (i.e. have it as upstream).
      const upstream = runGit(repo.path, ['rev-parse', '--abbrev-ref', 'local-of-remote@{upstream}']).trim();
      expect(upstream).toBe('origin/main');
    });

    it('createAndCheckoutBranch with merge=true carries a change to a file the start point also changed', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\ntwo\nthree\n' });
      runGit(repo.path, ['branch', 'other']);
      commit(repo.path, 'later', { 'a.txt': 'one\ntwo\nTHREE\n' });
      runGit(repo.path, ['checkout', '-q', 'other']);
      // Uncommitted, on a file that differs between here and main (another line).
      writeFileSync(`${repo.path}/a.txt`, 'ONE\ntwo\nthree\n');

      // A plain `checkout -b plain main` refuses: the change would be overwritten.
      await expect(svc.createAndCheckoutBranch('plain', 'main')).rejects.toThrow();
      // --merge does a 3-way merge of the change onto the new branch instead.
      await svc.createAndCheckoutBranch('topic', 'main', { merge: true });
      expect(currentBranch(repo.path)).toBe('topic');
      expect(readFileSync(`${repo.path}/a.txt`, 'utf8')).toBe('ONE\ntwo\nTHREE\n');
    });

    it('renameBranch updates the name', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['branch', 'old-name']);
      await svc.renameBranch('old-name', 'new-name');
      const names = (await svc.branches()).map(b => b.name);
      expect(names).toContain('new-name');
      expect(names).not.toContain('old-name');
    });

    it('deleteBranch removes a merged branch, and an unmerged one only with force', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['branch', 'merged']);
      runGit(repo.path, ['checkout', '-b', 'unmerged']);
      commit(repo.path, 'unmerged-only');
      runGit(repo.path, ['checkout', 'main']);
      const left = () => runGit(repo.path, ['branch', '--format=%(refname:short)']).trim().split('\n');

      await svc.deleteBranch('merged');
      await expect(svc.deleteBranch('unmerged')).rejects.toThrow();
      expect(left()).toEqual(['main', 'unmerged']);
      await svc.deleteBranch('unmerged', true);
      expect(left()).toEqual(['main']);
    });

    it('assertBranchMerged refuses exactly the branches that deleteBranch keeps without force', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['branch', 'merged']);
      runGit(repo.path, ['checkout', '-b', 'unmerged']);
      commit(repo.path, 'unmerged-only');
      runGit(repo.path, ['checkout', 'main']);
      // Merged into its upstream, though not into HEAD.
      runGit(repo.path, ['branch', 'pushed', 'unmerged']);
      runGit(repo.path, ['remote', 'add', 'origin', repo.path]);
      runGit(repo.path, ['update-ref', 'refs/remotes/origin/pushed', 'unmerged']);
      runGit(repo.path, ['branch', '-u', 'origin/pushed', 'pushed']);
      // In HEAD, but not in its upstream.
      runGit(repo.path, ['branch', 'ahead']);
      runGit(repo.path, ['update-ref', 'refs/remotes/origin/ahead', runGit(repo.path, ['commit-tree', '-m', 'other', 'HEAD^{tree}']).trim()]);
      runGit(repo.path, ['branch', '-u', 'origin/ahead', 'ahead']);
      // Its upstream is gone, so HEAD counts.
      runGit(repo.path, ['branch', 'gone']);
      runGit(repo.path, ['update-ref', 'refs/remotes/origin/gone', 'unmerged']);
      runGit(repo.path, ['branch', '-u', 'origin/gone', 'gone']);
      runGit(repo.path, ['update-ref', '-d', 'refs/remotes/origin/gone']);

      for (const [name, merged] of [['merged', true], ['unmerged', false], ['pushed', true], ['ahead', false], ['gone', true]] as const) {
        const outcome = (run: Promise<void>) => run.then(() => true, () => false);
        expect(await outcome(svc.assertBranchMerged(name)), name).toBe(merged);
        expect(await outcome(svc.deleteBranch(name)), name).toBe(merged);
      }
    });
  });

  describe('checkout', () => {
    it('switches to a branch, or to a commit with HEAD detached', async () => {
      const c1 = commit(repo.path, 'first');
      commit(repo.path, 'second');
      runGit(repo.path, ['branch', 'other']);
      await svc.checkout('other');
      expect(currentBranch(repo.path)).toBe('other');
      await svc.checkout(c1);
      expect(currentBranch(repo.path)).toBe('HEAD'); // detached
      expect(head(repo.path)).toBe(c1);
    });

    it('"stash and checkout" sets changes aside instead of carrying them over', async () => {
      // The stash-and-checkout option must leave the working tree clean on the
      // target branch and keep the local changes in the stash for later — it
      // must NOT immediately pop them back (which would make it identical to
      // "keep changes and checkout").
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['branch', 'other']);
      writeFileSync(join(repo.path, 'a.txt'), 'local edit\n');
      expect(await svc.isDirty()).toBe(true);

      await svc.stashSave('Auto-stash before checkout', true);
      await svc.checkout('other');

      expect(currentBranch(repo.path)).toBe('other');
      expect(await svc.isDirty()).toBe(false);              // tree clean, changes set aside
      expect((await svc.stashList()).length).toBe(1);       // changes preserved in the stash
    });
  });

  describe('amendCommit', () => {
    it('rewrites the last commit message when editing', async () => {
      commit(repo.path, 'original message', { 'a.txt': 'a\n' });
      await svc.amendCommit({ message: 'amended message' });
      const tip = (await svc.log()).find(c => c.hash !== UNCOMMITTED_HASH)!;
      expect(tip.subject).toBe('amended message');
    });

    it('folds staged changes into the last commit and keeps the message', async () => {
      commit(repo.path, 'base', { 'a.txt': 'a\n' });
      writeFileSync(join(repo.path, 'b.txt'), 'b\n');
      runGit(repo.path, ['add', 'b.txt']);
      await svc.amendCommit({ keepMessage: true });
      const files = (await svc.showCommitFiles('HEAD')).map(f => f.path);
      expect(files).toContain('b.txt');
      const tip = (await svc.log()).find(c => c.hash !== UNCOMMITTED_HASH)!;
      expect(tip.subject).toBe('base');
    });

    it('leaves unstaged changes out of the amend', async () => {
      commit(repo.path, 'base', { 'a.txt': 'a\n' });
      writeFileSync(join(repo.path, 'unstaged.txt'), 'u\n'); // never staged
      await svc.amendCommit({ keepMessage: true });
      const files = (await svc.showCommitFiles('HEAD')).map(f => f.path);
      expect(files).not.toContain('unstaged.txt');
    });

    it('resets the author date to now with resetDate', async () => {
      // helpers commit with GIT_AUTHOR_DATE=2024-01-01.
      commit(repo.path, 'old', { 'a.txt': 'a\n' });
      await svc.amendCommit({ keepMessage: true, resetDate: true });
      const tip = (await svc.log()).find(c => c.hash !== UNCOMMITTED_HASH)!;
      expect(tip.author.date.startsWith('2024-01-01')).toBe(false);
    });

    it('resets the author identity with resetAuthor', async () => {
      // helpers author commits as author@example.com; repo config user is test@example.com.
      commit(repo.path, 'by someone else', { 'a.txt': 'a\n' });
      await svc.amendCommit({ keepMessage: true, resetAuthor: true });
      const tip = (await svc.log()).find(c => c.hash !== UNCOMMITTED_HASH)!;
      expect(tip.author.email).toBe('test@example.com');
    });

    it('excludes staged changes when only is set (message/metadata only)', async () => {
      commit(repo.path, 'base', { 'a.txt': 'a\n' });
      writeFileSync(join(repo.path, 'staged.txt'), 's\n');
      runGit(repo.path, ['add', 'staged.txt']);
      await svc.amendCommit({ message: 'reworded', only: true });
      const files = (await svc.showCommitFiles('HEAD')).map(f => f.path);
      expect(files).not.toContain('staged.txt');
      const tip = (await svc.log()).find(c => c.hash !== UNCOMMITTED_HASH)!;
      expect(tip.subject).toBe('reworded');
    });

    it('keeps lines starting with # under commit.cleanup=strip', async () => {
      commit(repo.path, 'base', { 'a.txt': 'a\n' });
      runGit(repo.path, ['config', 'commit.cleanup', 'strip']);
      await svc.amendCommit({ message: 'title\n\n#123 fixed' });
      expect(runGit(repo.path, ['log', '-1', '--format=%B']).trim()).toBe('title\n\n#123 fixed');
      await svc.amendCommit({ keepMessage: true });
      expect(runGit(repo.path, ['log', '-1', '--format=%B']).trim()).toBe('title\n\n#123 fixed');
    });

    it('rejects an empty message when not keeping the message', async () => {
      commit(repo.path, 'base', { 'a.txt': 'a\n' });
      await expect(svc.amendCommit({ message: '   ' })).rejects.toThrow();
    });
  });

  describe('tag CRUD', () => {
    it('createTag (lightweight) stays lightweight under tag.gpgSign', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['config', 'tag.gpgSign', 'true']);
      await svc.createTag('v1.0');
      expect((await svc.tags()).find(t => t.name === 'v1.0')?.isAnnotated).toBe(false);
    });

    it("keeps a tag message's lines that start with #", async () => {
      commit(repo.path, 'init');
      await svc.createTag('v1.0', undefined, 'Release\n\n# Heading\n#12 fixed\nend');
      expect(runGit(repo.path, ['tag', '-l', '--format=%(contents)', 'v1.0']).trim()).toBe('Release\n\n# Heading\n#12 fixed\nend');
    });

    it('makes a lightweight tag at HEAD or a commit, an annotated one with a message, and deletes one', async () => {
      const first = commit(repo.path, 'first');
      const second = commit(repo.path, 'second');
      await svc.createTag('light');
      await svc.createTag('past', first);
      await svc.createTag('noted', undefined, 'first release');
      expect(runGit(repo.path, ['rev-parse', 'light', 'past', 'noted^{commit}']).trim().split('\n')).toEqual([second, first, second]);
      const tags = () => new GitService(repo.path).tags();
      expect((await tags()).map(t => [t.name, t.isAnnotated]).sort()).toEqual([['light', false], ['noted', true], ['past', false]]);
      expect((await tags()).find(t => t.name === 'noted')?.message).toBe('first release');

      await svc.deleteTag('past');
      expect((await tags()).map(t => t.name).sort()).toEqual(['light', 'noted']);
    });
  });

  describe('stash lifecycle', () => {
    beforeEach(() => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
    });

    async function dirtyTheTree() {
      writeFileSync(join(repo.path, 'a.txt'), 'two\n');
    }

    const top = () => runGit(repo.path, ['rev-parse', 'refs/stash']).trim();

    it.each(['drop', 'pop', 'apply', 'branch', 'restore'] as const)('%s acts on the chosen stash after a newer one took its index', async (action) => {
      await dirtyTheTree();
      await svc.stashSave('mine');
      const mine = top();
      writeFileSync(join(repo.path, 'a.txt'), 'newer\n');
      runGit(repo.path, ['stash', 'push', '-m', 'newer']);
      const newer = top();

      if (action === 'drop') await svc.stashDrop(mine);
      if (action === 'pop') await svc.stashPop(mine);
      if (action === 'apply') await svc.stashApply(mine);
      if (action === 'branch') await svc.stashBranch('from-mine', mine);
      if (action === 'restore') await svc.stashRestoreFiles(mine, ['a.txt']);

      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe(action === 'drop' ? 'one\n' : 'two\n');
      const kept = action === 'apply' || action === 'restore' ? [newer, mine] : [newer];
      expect((await svc.stashList()).map(s => s.hash)).toEqual(kept);
    });

    // A stash is removed by its index, which the other command moves.
    it.each([
      ['drop', 'drop'], ['drop', 'pop'], ['drop', 'branch'], ['drop', 'save'], ['pop', 'drop'], ['branch', 'drop'],
    ] as const)('%s removes the chosen stash also when a %s comes right after its lookup', async (action, meanwhile) => {
      for (const name of ['s0', 's1', 's2', 's3']) {
        writeFileSync(join(repo.path, 'a.txt'), `${name}\n`);
        runGit(repo.path, ['stash', 'push', '-m', name]);
      }
      const [s3, s2, s1, s0] = (await svc.stashList()).map(s => s.hash);
      if (meanwhile === 'save') writeFileSync(join(repo.path, 'a.txt'), 'newer\n');
      const run = (git: GitService, what: typeof action | typeof meanwhile, hash: string) => ({
        drop: () => git.stashDrop(hash), pop: () => git.stashPop(hash),
        branch: () => git.stashBranch(`from-${what}`, hash), save: () => git.stashSave('newer'),
      })[what]();

      // The sidebar has a GitService of its own.
      const sidebar = new GitService(repo.path);
      const internals = svc as unknown as { exec(args: string[]): Promise<string> };
      const exec = internals.exec.bind(svc);
      let other: Promise<void> | undefined;
      vi.spyOn(internals, 'exec').mockImplementation(async args => {
        const out = await exec(args);
        if (args[1] === 'list' && !other) {
          other = run(sidebar, meanwhile, s3);
          await Promise.race([other, new Promise(resolve => setTimeout(resolve, 200))]);
        }
        return out;
      });
      await run(svc, action, s1);
      await other;
      const left = runGit(repo.path, ['stash', 'list', '--format=%H']).trim().split('\n');
      expect(left).toEqual(meanwhile === 'save' ? [top(), s3, s2, s0] : [s2, s0]);
    });

    it('refuses to drop or pop a stash that is gone, leaving the others', async () => {
      await dirtyTheTree();
      await svc.stashSave('mine');
      const gone = top();
      await svc.stashDrop(gone);
      await dirtyTheTree();
      await svc.stashSave('other');

      await expect(svc.stashDrop(gone)).rejects.toMatchObject({ reason: 'stash-gone' });
      await expect(svc.stashPop(gone)).rejects.toMatchObject({ reason: 'stash-gone' });
      expect((await svc.stashList()).map(s => s.hash)).toEqual([top()]);
    });

    it('stashSave + list + drop', async () => {
      await dirtyTheTree();
      await svc.stashSave('wip changes');
      const stashes = await svc.stashList();
      expect(stashes.length).toBe(1);
      expect(stashes[0].message).toContain('wip changes');

      await svc.stashDrop(top());
      expect((await svc.stashList()).length).toBe(0);
    });

    it('stashTop changes only when a stash push makes a stash', async () => {
      expect(await svc.stashTop()).toBeNull();
      await svc.stashSave('nothing to stash');
      expect(await svc.stashTop()).toBeNull();
      await dirtyTheTree();
      await svc.stashSave('wip');
      expect(await svc.stashTop()).toBe((await svc.stashList())[0].hash);
    });

    it('stashSave with includeUntracked captures new files', async () => {
      writeFileSync(join(repo.path, 'untracked.txt'), 'fresh\n');
      await svc.stashSave('with untracked', true);
      expect((await svc.stashList()).length).toBe(1);
    });

    it('stashRestoreFiles restores tracked and untracked files, and folders of either', async () => {
      await dirtyTheTree();
      writeFileSync(join(repo.path, 'new.txt'), 'fresh\n');
      mkdirSync(join(repo.path, 'dir'));
      writeFileSync(join(repo.path, 'dir', 'n.txt'), 'nested\n');
      await svc.stashSave('mixed', true);

      await svc.stashRestoreFiles(top(), ['a.txt', 'new.txt']);
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('two\n');
      expect(readFileSync(join(repo.path, 'new.txt'), 'utf-8')).toBe('fresh\n');

      await svc.stashRestoreFiles(top(), ['dir']);
      expect(readFileSync(join(repo.path, 'dir', 'n.txt'), 'utf-8')).toBe('nested\n');
    });

    it('stashRestoreFiles takes a name with glob characters literally', async () => {
      commit(repo.path, 'glob names', { '[ab].txt': '1\n', 'a.txt': '1\n' });
      writeFileSync(join(repo.path, '[ab].txt'), '2\n');
      writeFileSync(join(repo.path, 'a.txt'), '2\n');
      await svc.stashSave('both');

      await svc.stashRestoreFiles(top(), ['[ab].txt']);
      expect(readFileSync(join(repo.path, '[ab].txt'), 'utf-8')).toBe('2\n');
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('1\n');
    });

    it('stashApply restores changes without dropping', async () => {
      await dirtyTheTree();
      await svc.stashSave('keep me');
      // working tree restored to clean state by stash
      expect(await svc.isDirty()).toBe(false);

      await svc.stashApply(top());
      expect(await svc.isDirty()).toBe(true);
      expect((await svc.stashList()).length).toBe(1); // still there
    });

    it('stashPop applies and drops', async () => {
      await dirtyTheTree();
      await svc.stashSave('pop me');
      await svc.stashPop(top());
      expect(await svc.isDirty()).toBe(true);
      expect((await svc.stashList()).length).toBe(0);
    });

    it('stashBranch makes the branch at the stash\'s base, applies it there and drops it', async () => {
      await dirtyTheTree();
      const base = runGit(repo.path, ['rev-parse', 'HEAD']).trim();
      await svc.stashSave('branch me');
      // Move the original branch on, so the stash's base is no longer HEAD.
      commit(repo.path, 'later', { 'later.txt': 'x\n' });
      await svc.stashBranch('from-stash', top());
      expect(runGit(repo.path, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe('from-stash');
      expect(runGit(repo.path, ['rev-parse', 'HEAD']).trim()).toBe(base);
      expect(await svc.isDirty()).toBe(true);
      expect((await svc.stashList()).length).toBe(0);
    });

    it('stashBranch refuses an option-like branch name', async () => {
      await expect(svc.stashBranch('-b', head(repo.path))).rejects.toThrow();
    });

    it('stashSave with keepIndex creates a stash but leaves staged changes in place', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      writeFileSync(join(repo.path, 'a.txt'), 'staged change\n');
      runGit(repo.path, ['add', 'a.txt']);
      const before = (await svc.stashList()).length;

      await svc.stashSave('keep', false, true); // keepIndex → --keep-index

      expect((await svc.stashList()).length).toBe(before + 1);
      // --keep-index restores the staged content to the working tree.
      const { staged } = await svc.getUncommittedDiff();
      expect(staged.map(s => s.path)).toContain('a.txt');
    });
  });

  // A stash is internally a merge commit (parent 1 = base, parent 2 = index,
  // parent 3 = untracked snapshot). The diff viewer must show only what the
  // stash actually changed vs its base — not a union against every parent,
  // which falsely flags most of the repo as added/deleted (issue #45).
  describe('stash diff (issue #45)', () => {
    beforeEach(() => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
    });

    async function stashHash(): Promise<string> {
      const stashes = await svc.stashList();
      return stashes[0].hash!;
    }

    it('showCommitFiles on an untracked-only stash lists just the stashed file', async () => {
      writeFileSync(join(repo.path, 'b.txt'), 'b\n');
      await svc.stashSave('untracked only', true); // -u

      const files = await svc.showCommitFiles(await stashHash());
      const paths = files.map(f => f.path);

      expect(paths).toEqual(['b.txt']);
      expect(files[0].status).toBe('A');
    });

    it('multiCommitFiles tells a stash by its abbreviated hash, as the single-commit view does', async () => {
      writeFileSync(join(repo.path, 'a.txt'), 'two\n');
      writeFileSync(join(repo.path, 'b.txt'), 'b\n');
      await svc.stashSave('both', true); // -u

      const files = await svc.multiCommitFiles([(await stashHash()).slice(0, 10)]);

      // Read as a plain commit, the stash's untracked b.txt would be missing.
      expect(files.map(f => [f.path, f.status])).toEqual([['a.txt', 'M'], ['b.txt', 'A']]);
    });

    it('showCommitDiff on an untracked-only stash reads the file from the untracked snapshot', async () => {
      writeFileSync(join(repo.path, 'b.txt'), 'b\n');
      await svc.stashSave('untracked only', true); // -u

      const diffs = await svc.showCommitDiff(await stashHash(), 'b.txt');

      expect(diffs.map(d => d.file)).toEqual(['b.txt']);
    });

    it('showCommitFiles on a tracked-change stash lists only the modified file', async () => {
      writeFileSync(join(repo.path, 'a.txt'), 'two\n');
      await svc.stashSave('tracked change');

      const files = await svc.showCommitFiles(await stashHash());

      expect(files.map(f => f.path)).toEqual(['a.txt']);
      expect(files[0].status).toBe('M');
    });

    it('showCommitFiles on a mixed stash lists tracked and untracked changes only', async () => {
      writeFileSync(join(repo.path, 'a.txt'), 'two\n'); // tracked modify
      writeFileSync(join(repo.path, 'b.txt'), 'b\n');    // untracked add
      await svc.stashSave('mixed', true); // -u

      const files = await svc.showCommitFiles(await stashHash());
      const byPath = new Map(files.map(f => [f.path, f.status]));

      expect([...byPath.keys()].sort()).toEqual(['a.txt', 'b.txt']);
      expect(byPath.get('a.txt')).toBe('M');
      expect(byPath.get('b.txt')).toBe('A');
    });

    // #128: revision pairs for the multi-diff editor.
    it('getStashDiffEntries pairs base/stash for tracked and empty/snapshot for untracked', async () => {
      commit(repo.path, 'add c', { 'c.txt': 'c\n' });
      writeFileSync(join(repo.path, 'a.txt'), 'two\n');   // tracked modify
      rmSync(join(repo.path, 'c.txt'));                    // tracked delete
      writeFileSync(join(repo.path, 'b.txt'), 'b\n');     // untracked add
      await svc.stashSave('mixed', true); // -u

      const hash = await stashHash();
      const parents = runGit(repo.path, ['log', '-1', '--format=%P', hash]).trim().split(' ');
      const empty = await svc.getEmptyTreeRef();
      const byPath = new Map((await svc.getStashDiffEntries(hash)).map(e => [e.path, e]));

      expect([...byPath.keys()].sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
      expect(byPath.get('a.txt')).toMatchObject({ status: 'M', leftRef: parents[0], rightRef: hash });
      expect(byPath.get('c.txt')).toMatchObject({ status: 'D', leftRef: parents[0], rightRef: empty });
      expect(byPath.get('b.txt')).toMatchObject({ status: 'A', leftRef: empty, rightRef: parents[2] });
    });
  });

  describe('reset', () => {
    it('soft reset keeps working tree, moves HEAD', async () => {
      commit(repo.path, 'first', { 'a.txt': '1\n' });
      const c2 = commit(repo.path, 'second', { 'a.txt': '2\n' });
      commit(repo.path, 'third', { 'a.txt': '3\n' });

      await svc.reset(c2, 'soft');
      // HEAD moved to c2
      expect(head(repo.path)).toBe(c2);
      // But working file still has the "third" content
      expect(existsSync(join(repo.path, 'a.txt'))).toBe(true);
      // And there are staged changes (the third commit's content is now staged)
      const { staged } = await svc.getUncommittedDiff();
      expect(staged.map(s => s.path)).toContain('a.txt');
    });

    it('hard reset wipes working tree to target', async () => {
      commit(repo.path, 'first', { 'a.txt': '1\n' });
      const c2 = commit(repo.path, 'second', { 'a.txt': '2\n' });
      commit(repo.path, 'third', { 'a.txt': '3\n' });

      await svc.reset(c2, 'hard');
      expect(head(repo.path)).toBe(c2);
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('2\n');
    });

    it('mixed reset moves HEAD and unstages, but keeps the working tree', async () => {
      commit(repo.path, 'first', { 'a.txt': '1\n' });
      const c1 = head(repo.path);
      commit(repo.path, 'second', { 'a.txt': '2\n' });

      await svc.reset(c1, 'mixed');
      expect(head(repo.path)).toBe(c1);
      // Working tree keeps the "second" content…
      expect(readFileSync(join(repo.path, 'a.txt'), 'utf-8')).toBe('2\n');
      // …but the index was reset, so it shows up as an unstaged change.
      const { unstaged } = await svc.getUncommittedDiff();
      expect(unstaged.map(s => s.path)).toContain('a.txt');
    });
  });

  describe('a directory named like the branch', () => {
    it('diffFiles, diffCommits and diffCommitToWorking still read it as a ref', async () => {
      commit(repo.path, 'base', { 'a.txt': '1\n' });
      runGit(repo.path, ['branch', 'docs']);
      commit(repo.path, 'adds docs/', { 'docs/x.md': 'x\n' });
      expect((await svc.diffFiles('docs', 'HEAD')).map(f => f.path)).toEqual(['docs/x.md']);
      expect((await svc.diffCommits('docs', 'HEAD')).map(d => d.file)).toEqual(['docs/x.md']);
      expect((await svc.diffCommitToWorking('docs')).map(d => d.file)).toEqual(['docs/x.md']);
    });
  });

  describe('a file whose name starts with -', () => {
    it('can be diffed in its commit and staged', async () => {
      const tip = commit(repo.path, 'adds -config.yml', { '-config.yml': 'a: 1\n' });
      const diffs = await svc.showCommitDiff(tip, '-config.yml');
      expect(diffs.map(d => d.file)).toEqual(['-config.yml']);
      writeFileSync(join(repo.path, '-config.yml'), 'a: 2\n');
      await svc.stageFile('-config.yml');
      expect(runGit(repo.path, ['diff', '--cached', '--name-only']).trim()).toBe('-config.yml');
    });
  });

  describe('a file named like the ref', () => {
    // Without `--` git refuses such a ref as "ambiguous argument".
    it('reset, checkout, the rebase list and the pinned log still read it as a ref', async () => {
      const base = commit(repo.path, 'base');
      runGit(repo.path, ['branch', 'side']);
      const tip = commit(repo.path, 'adds a file named side', { side: 'x' });
      await svc.reset('side', 'mixed');
      expect(head(repo.path)).toBe(base);
      runGit(repo.path, ['reset', '--hard', tip]);
      await svc.checkout('side');
      expect(currentBranch(repo.path)).toBe('side');
      await svc.checkout('main');
      expect((await svc.getRebaseCommits('side')).map(c => c.hash)).toEqual([tip]);
      runGit(repo.path, ['tag', 'v1']);
      writeFileSync(join(repo.path, 'v1'), '');
      expect((await svc.logPinnedCommit(tip.slice(0, 7), 5)).map(c => c.hash)).toContain(tip);
    });
  });

  describe('resetImpact', () => {
    it('an ancestor of HEAD: counts the commits above it, isAncestor true', async () => {
      const c1 = commit(repo.path, 'first');
      commit(repo.path, 'second');
      commit(repo.path, 'third');
      expect(await svc.resetImpact(c1)).toEqual({ lost: 2, isAncestor: true });
    });

    it('a commit on another branch: counts HEAD-only commits, isAncestor false', async () => {
      commit(repo.path, 'base');
      const main = currentBranch(repo.path);
      runGit(repo.path, ['checkout', '-b', 'other']);
      const other = commit(repo.path, 'other work');
      runGit(repo.path, ['checkout', main]);
      commit(repo.path, 'main 1');
      commit(repo.path, 'main 2');
      expect(await svc.resetImpact(other)).toEqual({ lost: 2, isAncestor: false });
    });
  });

  describe('stageFile', () => {
    it('moves a file from unstaged to staged', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      writeFileSync(join(repo.path, 'a.txt'), 'two\n');

      // before: a.txt is unstaged
      let result = await svc.getUncommittedDiff();
      expect(result.unstaged.some(s => s.path === 'a.txt')).toBe(true);

      await svc.stageFile('a.txt');

      result = await svc.getUncommittedDiff();
      expect(result.staged.some(s => s.path === 'a.txt')).toBe(true);
    });

    // git refuses the second one while the first holds index.lock.
    it('stages files asked for at the same time, also after one that fails', async () => {
      const files = Array.from({ length: 8 }, (_, i) => `f${i}.txt`);
      commit(repo.path, 'init', Object.fromEntries(files.map(f => [f, 'one\n'])));
      for (const f of files) writeFileSync(join(repo.path, f), 'two\n');
      const results = await Promise.allSettled(['missing.txt', ...files].map(f => new GitService(repo.path).stageFile(f)));
      expect(results.map(r => r.status)).toEqual(['rejected', ...files.map(() => 'fulfilled')]);
      expect(runGit(repo.path, ['diff', '--cached', '--name-only']).trim().split('\n')).toEqual(files);
    });
  });

  describe('addRemote / removeRemote', () => {
    it('adds a remote with any URL git accepts, refuses the others, and removes one', async () => {
      commit(repo.path, 'init');
      const accepted = [
        'https://example.com/r.git', 'git@github.com:org/repo.git', 'github-work:org/repo.git', '/srv/git/repo.git',
        '../other/repo', 'file:///srv/git/repo.git', 'ssh://git@example.com:2222/repo.git',
      ];
      for (const [i, url] of accepted.entries()) {
        await svc.addRemote(`r${i}`, url);
        expect(runGit(repo.path, ['remote', 'get-url', `r${i}`]).trim()).toBe(url);
      }
      for (const url of ['ext::sh -c touch% /tmp/pwned', 'evil://example.com/repo', '--upload-pack=touch /tmp/pwned', 'https://example.com/r.git\nfoo', '   ']) {
        await expect(svc.addRemote('bad', url), url).rejects.toThrow();
      }
      expect((await svc.remotes()).map(r => r.name)).toEqual(accepted.map((_, i) => `r${i}`));

      await svc.removeRemote('r0');
      expect((await svc.remotes()).map(r => r.name)).not.toContain('r0');
    });
  });

  describe('fastForwardRef (update a non-current branch in place)', () => {
    it('fast-forwards a non-current branch without touching HEAD or the working tree', async () => {
      // topic branches off init, then main advances past it. topic is a strict
      // ancestor of main → the update is a fast-forward.
      const init = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['branch', 'topic', init]);
      const mainTip = commit(repo.path, 'main second', { 'b.txt': 'b\n' });
      // We stay on main; topic is the non-current branch being advanced.
      expect(currentBranch(repo.path)).toBe('main');
      writeFileSync(join(repo.path, 'dirty.txt'), 'uncommitted\n');

      await svc.fastForwardRef('topic', 'main');

      // topic now points at main's tip…
      expect(runGit(repo.path, ['rev-parse', 'topic']).trim()).toBe(mainTip);
      // …while HEAD stays on main and the working-tree edit is untouched.
      expect(currentBranch(repo.path)).toBe('main');
      expect(head(repo.path)).toBe(mainTip);
      expect(existsSync(join(repo.path, 'dirty.txt'))).toBe(true);
    });

    it('rejects a non-fast-forward update so diverged commits are never clobbered', async () => {
      // init → main adds m1; topic (from init) adds its own t1. The histories
      // diverge, so advancing topic to main is NOT a fast-forward and the
      // `+`-less refspec must make git refuse it.
      const init = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['branch', 'topic', init]);
      commit(repo.path, 'main m1', { 'm.txt': 'm\n' });
      runGit(repo.path, ['checkout', 'topic']);
      const topicTip = commit(repo.path, 'topic t1', { 't.txt': 't\n' });
      runGit(repo.path, ['checkout', 'main']);

      await expect(svc.fastForwardRef('topic', 'main')).rejects.toThrow();
      // topic is unchanged — its own commit survived.
      expect(runGit(repo.path, ['rev-parse', 'topic']).trim()).toBe(topicTip);
    });

    it('keeps the other branches with fetch.prune, whichever form the source has', async () => {
      const init = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['branch', 'topic', init]);
      runGit(repo.path, ['branch', 'other', init]);
      const mainTip = commit(repo.path, 'main second', { 'b.txt': 'b\n' });
      runGit(repo.path, ['config', 'fetch.prune', 'true']);

      await svc.fastForwardRef('topic', 'main');

      expect(runGit(repo.path, ['rev-parse', 'topic']).trim()).toBe(mainTip);
      expect(runGit(repo.path, ['rev-parse', 'other']).trim()).toBe(init);
    });

    it('updates a branch whose name starts with tags/ instead of creating a tag', async () => {
      const init = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['branch', 'tags/v1', init]);
      const mainTip = commit(repo.path, 'main second', { 'b.txt': 'b\n' });

      await svc.fastForwardRef('tags/v1', 'refs/heads/main');

      expect(runGit(repo.path, ['rev-parse', 'refs/heads/tags/v1']).trim()).toBe(mainTip);
      expect(runGit(repo.path, ['tag', '--list']).trim()).toBe('');
    });
  });
});
