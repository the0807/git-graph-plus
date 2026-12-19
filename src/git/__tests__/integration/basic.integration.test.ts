import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, writeFileSync, statSync, utimesSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { MAX_DIFF_CONTENT_BYTES } from '../../git-diff';
import { isFullHash } from '../../commit-hash';
import { UNCOMMITTED_HASH } from '../../uncommitted';
import { TempRepo, commit, createTempRepo, runGit, seedBranches, currentBranch, head } from './helpers';

describe('GitService integration — basic queries', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  describe('optional locks', () => {
    it('reading status does not rewrite the index (no self-triggered refresh)', async () => {
      commit(repo.path, 'one', { 'a.txt': '1\n' });
      const index = join(repo.path, '.git', 'index');
      // Make the index's cached stat info stale, as an editor save does.
      const later = new Date(Date.now() + 5000);
      utimesSync(join(repo.path, 'a.txt'), later, later);
      // Date the index an hour back: a rewrite would then show as a new
      // mtime even on a file system with coarse timestamps.
      const earlier = new Date(Date.now() - 3600_000);
      utimesSync(index, earlier, earlier);
      const before = statSync(index).mtimeMs;
      await svc.log();
      await svc.getUncommittedDiff();
      expect(statSync(index).mtimeMs).toBe(before);
    });
  });

  describe('diff content', () => {
    it('reads both sides of every file when an added file has a space in its name', async () => {
      // The added file's old side comes back as `<spec> missing`, and its
      // spec holds a space: that once read as a header and lost every blob after it.
      commit(repo.path, 'base', { 'z.txt': 'old\n' });
      const tip = commit(repo.path, 'change', { 'a b.txt': 'new\n', 'z.txt': 'changed\n' });

      const diffs = await svc.diffCommits(`${tip}^`, tip);
      expect(diffs.find(d => d.file === 'a b.txt')?.content).toMatchObject({ oldText: '', newText: 'new\n' });
      expect(diffs.find(d => d.file === 'z.txt')?.content).toMatchObject({ oldText: 'old\n', newText: 'changed\n' });
    });
  });

  describe('diff content size cap', () => {
    it('sends a diff of an oversized file as hunks only, without full text', async () => {
      const big = 'x'.repeat(99) + '\n';
      const lines = Math.ceil(MAX_DIFF_CONTENT_BYTES / big.length) + 10;
      commit(repo.path, 'small', { 'big.txt': 'start\n', 'small.txt': 'a\n' });
      const tip = commit(repo.path, 'grow', { 'big.txt': big.repeat(lines), 'small.txt': 'b\n' });

      const diffs = await svc.diffCommits(`${tip}^`, tip);
      const bigDiff = diffs.find(d => d.file === 'big.txt');
      const smallDiff = diffs.find(d => d.file === 'small.txt');
      expect(bigDiff).toBeDefined();
      expect(bigDiff!.hunks.length).toBeGreaterThan(0);
      expect(bigDiff!.content).toBeUndefined();
      expect(smallDiff!.content).toMatchObject({ oldText: 'a\n', newText: 'b\n' });
    });

    it('stops the batched read early when a blob is far over the cap, then reads the rest in one more batch', async () => {
      const big = 'y'.repeat(99) + '\n';
      const lines = Math.ceil((8 * MAX_DIFF_CONTENT_BYTES) / big.length);
      commit(repo.path, 'small', { 'big.txt': 'start\n', 'a.txt': 'a1\n', 'b.txt': 'b1\n' });
      const tip = commit(repo.path, 'grow', { 'big.txt': big.repeat(lines), 'a.txt': 'a2\n', 'b.txt': 'b2\n' });
      const batches: Array<{ limit?: number; failed: boolean }> = [];
      const calls: string[][] = [];
      type Exec = (args: string[], options?: { maxBufferBytes?: number }) => Promise<string>;
      const host = svc as unknown as { exec: Exec };
      const exec = host.exec.bind(svc);
      host.exec = (args, options) => {
        calls.push(args);
        const p = exec(args, options);
        if (args[0] === 'cat-file' && args[1] === '--batch') {
          const entry = { limit: options?.maxBufferBytes, failed: false };
          batches.push(entry);
          p.catch(() => { entry.failed = true; });
        }
        return p;
      };

      const diffs = await svc.diffCommits(`${tip}^`, tip);
      const bigDiff = diffs.find(d => d.file === 'big.txt')!;
      expect(bigDiff.hunks.length).toBeGreaterThan(0);
      expect(bigDiff.content).toBeUndefined();
      expect(diffs.find(d => d.file === 'a.txt')!.content).toMatchObject({ oldText: 'a1\n', newText: 'a2\n' });
      // Six blobs: the first read may not run past six times the cap plus headers.
      expect(batches[0].limit).toBeLessThan(7 * MAX_DIFF_CONTENT_BYTES);
      expect(batches[0].failed).toBe(true);
      // Sized once, then one read of the small ones: no git show per side.
      expect(calls.filter(c => c[0] === 'cat-file' && c[1] === '--batch-check')).toHaveLength(1);
      expect(batches).toHaveLength(2);
      expect(batches[1].failed).toBe(false);
      expect(calls.filter(c => c[0] === 'show')).toHaveLength(0);
    });

    it('reads every file\'s text with one git process, both sides', async () => {
      const a = commit(repo.path, 'one', { 'keep.txt': 'k1\n', 'gone.txt': 'g\n', 'my file.txt': 's1\n', 'ko.txt': '가\n' });
      runGit(repo.path, ['rm', '-q', 'gone.txt']);
      const b = commit(repo.path, 'two', { 'keep.txt': 'k2\n', 'new.txt': 'n\n', 'my file.txt': 's2\n', 'ko.txt': '나\n' });
      const calls: string[][] = [];
      type Exec = (args: string[], options?: object) => Promise<string>;
      const host = svc as unknown as { exec: Exec };
      const exec = host.exec.bind(svc);
      host.exec = (args, options) => { calls.push(args); return exec(args, options); };

      const diffs = await svc.diffCommits(a, b);

      const text = (file: string) => diffs.find(d => d.file === file)?.content;
      expect(text('keep.txt')).toMatchObject({ oldText: 'k1\n', newText: 'k2\n' });
      expect(text('gone.txt')).toMatchObject({ oldText: 'g\n', newText: '' });
      expect(text('new.txt')).toMatchObject({ oldText: '', newText: 'n\n' });
      expect(text('my file.txt')).toMatchObject({ oldText: 's1\n', newText: 's2\n' });
      expect(text('ko.txt')).toMatchObject({ oldText: '가\n', newText: '나\n' });
      expect(calls.filter(c => c[0] === 'cat-file')).toHaveLength(1);
      expect(calls.filter(c => c[0] === 'show')).toHaveLength(0);
    });

    // Windows can't name a file with a line break.
    it.skipIf(process.platform === 'win32')('reads a file whose name has a line break on its own', async () => {
      const a = commit(repo.path, 'one', { 'odd\nname.txt': '1\n', 'plain.txt': 'p1\n' });
      const b = commit(repo.path, 'two', { 'odd\nname.txt': '2\n', 'plain.txt': 'p2\n' });
      const diffs = await svc.diffCommits(a, b);
      expect(diffs.find(d => d.file === 'odd\nname.txt')?.content).toMatchObject({ oldText: '1\n', newText: '2\n' });
      expect(diffs.find(d => d.file === 'plain.txt')?.content).toMatchObject({ oldText: 'p1\n', newText: 'p2\n' });
    });

    it('diffCommits narrows to the given paths', async () => {
      const a = commit(repo.path, 'one', { 'x.txt': '1\n', 'y.txt': '1\n' });
      const b = commit(repo.path, 'two', { 'x.txt': '2\n', 'y.txt': '2\n' });
      const diffs = await svc.diffCommits(a, b, ['y.txt']);
      expect(diffs.map(d => d.file)).toEqual(['y.txt']);
    });
  });

  describe('log', () => {
    it('returns commits in reverse chronological order', async () => {
      commit(repo.path, 'first', { 'a.txt': '1\n' });
      commit(repo.path, 'second', { 'a.txt': '2\n' });
      const tip = commit(repo.path, 'third', { 'a.txt': '3\n' });

      const commits = await svc.log();
      expect(commits.length).toBeGreaterThanOrEqual(3);
      expect(commits[0].hash).toBe(tip);
      expect(commits[0].subject).toBe('third');
      expect(commits[1].subject).toBe('second');
      expect(commits[2].subject).toBe('first');
    });

    it('maps author and committer through .mailmap like git log does', async () => {
      const tip = commit(repo.path, 'mapped');
      // helpers commit as author@example.com / committer@example.com.
      writeFileSync(join(repo.path, '.mailmap'), [
        'Canonical Author <canonical-author@example.com> <author@example.com>',
        'Canonical Committer <canonical-committer@example.com> <committer@example.com>',
        '',
      ].join('\n'));

      const c = (await svc.log()).find(x => x.hash === tip)!;
      expect(c.author.name).toBe('Canonical Author');
      expect(c.author.email).toBe('canonical-author@example.com');
      expect(c.committer.name).toBe('Canonical Committer');
      expect(c.committer.email).toBe('canonical-committer@example.com');
    });

    it('shortHash follows core.abbrev like git does', async () => {
      const tip = commit(repo.path, 'abbrev');
      runGit(repo.path, ['config', 'core.abbrev', '10']);
      expect(await svc.shortHash(tip)).toBe(tip.slice(0, 10));
    });

    it('respects limit option', async () => {
      for (let i = 0; i < 5; i++) commit(repo.path, `c${i}`);
      const commits = await svc.log({ limit: 2 });
      expect(commits).toHaveLength(2);
    });

    it('captures parent relationships across merges', async () => {
      const { mainTip, featureTip } = seedBranches(repo.path);
      runGit(repo.path, ['merge', '--no-ff', '-m', 'merge feature', 'feature']);

      const commits = await svc.log();
      const mergeCommit = commits[0];
      // Merge commit has two parents (main tip + feature tip)
      expect(mergeCommit.parents.length).toBe(2);
      expect(mergeCommit.parents).toContain(mainTip);
      expect(mergeCommit.parents).toContain(featureTip);
    });

    it('prepends an UNCOMMITTED row carrying the staged/unstaged counts', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n', 'b.txt': 'b\n' });
      writeFileSync(`${repo.path}/a.txt`, 'staged\n');
      runGit(repo.path, ['add', 'a.txt']);     // 1 staged
      writeFileSync(`${repo.path}/b.txt`, 'unstaged\n'); // 1 unstaged

      const commits = await svc.log();
      expect(commits[0].hash).toBe(UNCOMMITTED_HASH);
      expect(commits[0].subject).toBe('Uncommitted changes (2)');
      expect(commits[0].uncommitted).toEqual({ staged: 1, unstaged: 1 });
    });

    it('filters by branch when a directory has the same name', async () => {
      const base = commit(repo.path, 'add tests', { 'test/example.txt': 'example' });
      runGit(repo.path, ['branch', 'test']);
      commit(repo.path, 'main only');

      const commits = await svc.log({ branches: ['test'] });
      expect(commits.map(c => c.hash)).toEqual([base]);
    });

    it('scopes history to the given branches filter', async () => {
      // main: init -> m2 ; feature (from init): f1
      const init = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      commit(repo.path, 'm2', { 'm.txt': 'm\n' });
      runGit(repo.path, ['checkout', '-b', 'feature', init]);
      commit(repo.path, 'f1', { 'f.txt': 'f\n' });
      runGit(repo.path, ['checkout', 'main']);

      const subjects = (await svc.log({ branches: ['feature'] })).map(c => c.subject);
      // feature reaches init + f1, but not main-only m2.
      expect(subjects).toContain('f1');
      expect(subjects).toContain('init');
      expect(subjects).not.toContain('m2');
    });

    it('includes a commit reachable only from a detached HEAD', async () => {
      const base = commit(repo.path, 'base', { 'a.txt': '1\n' });
      runGit(repo.path, ['checkout', '--detach', base]);
      const detached = commit(repo.path, 'detached', { 'a.txt': '2\n' });

      const commits = await svc.log();
      expect(commits.map((c) => c.hash)).toContain(detached);
    });
  });

  describe('log() — stash insertion', () => {
    it('inserts stash entries into the commit list near their base commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const beforeStash = head(repo.path);
      // Dirty the tree and stash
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

  describe('branches', () => {
    it('does not list a pseudo-branch when HEAD is detached', async () => {
      const base = commit(repo.path, 'base');
      runGit(repo.path, ['checkout', '--detach', base]);
      const branches = await svc.branches();
      expect(branches.some(b => b.name.startsWith('('))).toBe(false);
      expect(branches.some(b => b.current)).toBe(false);
    });

    it('head() reports detached state and the full hash', async () => {
      const base = commit(repo.path, 'base');
      expect(await svc.head()).toEqual({ detached: false, hash: base });
      runGit(repo.path, ['checkout', '--detach', base]);
      expect(await svc.head()).toEqual({ detached: true, hash: base });
    });

    it('head() on an unborn repo returns an empty hash', async () => {
      expect(await svc.head()).toEqual({ detached: false, hash: '' });
    });

    it('log() and stats() on an orphan branch still show the other branches', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['checkout', '--orphan', 'pages']);
      const commits = await svc.log();
      expect(commits.map(c => c.subject)).toContain('init');
      const stats = await svc.stats();
      expect(stats.byAuthor.length).toBe(1);
    });

    it('log() on a repo with no commits is empty, not an error', async () => {
      const commits = await svc.log();
      expect(commits.filter(c => c.hash !== UNCOMMITTED_HASH)).toEqual([]);
    });

    it('reports the initial branch with HEAD marker', async () => {
      commit(repo.path, 'init');
      const branches = await svc.branches();
      const current = branches.find(b => b.current);
      expect(current).toBeDefined();
      expect(current?.name).toBe('main');
    });

    it('lists multiple local branches', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['branch', 'feature-a']);
      runGit(repo.path, ['branch', 'feature-b']);
      const branches = await svc.branches();
      const names = branches.map(b => b.name);
      expect(names).toContain('main');
      expect(names).toContain('feature-a');
      expect(names).toContain('feature-b');
    });

    // git's short names turn into `remotes/origin/foo` / `heads/...` when ambiguous.
    it('keeps real branch names where git would shorten them ambiguously', async () => {
      const base = commit(repo.path, 'init');
      runGit(repo.path, ['remote', 'add', 'origin', 'https://example.com/r.git']);
      runGit(repo.path, ['update-ref', 'refs/remotes/origin/foo', base]);
      runGit(repo.path, ['branch', 'origin/foo']);
      runGit(repo.path, ['branch', 'heads/x']);
      await svc.setUpstream('heads/x', 'origin', 'foo');
      const branches = await svc.branches();
      expect(branches.map(b => [b.name, b.remote ?? null, b.upstream ?? null]).sort()).toEqual([
        ['heads/x', null, 'origin/foo'],
        ['main', null, null],
        ['origin/foo', 'origin', null],
        ['origin/foo', null, null],
      ].sort());
    });
  });

  describe('tags', () => {
    it('keeps the name of a tag that shares it with a branch', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['tag', 'v1']);
      runGit(repo.path, ['branch', 'v1']);
      expect((await svc.tags()).map(t => t.name)).toEqual(['v1']);
    });

    it('lists lightweight and annotated tags', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['tag', 'v1.0.0']);
      runGit(repo.path, ['tag', '-a', 'v1.1.0', '-m', 'annotated tag']);
      const tags = await svc.tags();
      const names = tags.map(t => t.name);
      expect(names).toContain('v1.0.0');
      expect(names).toContain('v1.1.0');
    });

    it('lists every tag under column.ui=always', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['tag', 'a1']);
      runGit(repo.path, ['tag', 'a2']);
      runGit(repo.path, ['config', 'column.ui', 'always']);
      expect((await svc.tags()).map(t => t.name).sort()).toEqual(['a1', 'a2']);
    });

    it('returns empty array when no tags', async () => {
      commit(repo.path, 'init');
      const tags = await svc.tags();
      expect(tags).toEqual([]);
    });
  });

  describe('remotes', () => {
    it('returns empty array when no remotes', async () => {
      commit(repo.path, 'init');
      const remotes = await svc.remotes();
      expect(remotes).toEqual([]);
    });

    it('lists configured remotes with URLs', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['remote', 'add', 'origin', 'https://example.com/r.git']);
      runGit(repo.path, ['remote', 'add', 'upstream', 'https://example.com/u.git']);
      const remotes = await svc.remotes();
      expect(remotes.find(r => r.name === 'origin')?.fetchUrl).toContain('example.com/r.git');
      expect(remotes.find(r => r.name === 'upstream')?.fetchUrl).toContain('example.com/u.git');
    });
  });

  describe('isDirty / status', () => {
    it('false when working tree clean', async () => {
      commit(repo.path, 'init');
      expect(await svc.isDirty()).toBe(false);
    });

    it('true when unstaged changes exist', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      // mutate working tree
      writeFileSync(`${repo.path}/a.txt`, 'mutated\n');
      expect(await svc.isDirty()).toBe(true);
    });

    it('ignores untracked files (matches git status -uno semantics)', async () => {
      commit(repo.path, 'init');
      writeFileSync(`${repo.path}/new.txt`, 'new\n');
      // isDirty is used to block checkout, which git itself permits when only
      // untracked files exist (they don't conflict with switching refs).
      expect(await svc.isDirty()).toBe(false);
    });
  });

  describe('getUncommittedDiff', () => {
    it('separates staged from unstaged changes', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n', 'b.txt': 'b\n' });
      writeFileSync(`${repo.path}/a.txt`, 'staged change\n');
      runGit(repo.path, ['add', 'a.txt']);
      writeFileSync(`${repo.path}/b.txt`, 'unstaged change\n');

      const result = await svc.getUncommittedDiff();
      expect(result.staged.map(s => s.path)).toContain('a.txt');
      expect(result.unstaged.map(s => s.path)).toContain('b.txt');
    });

    it('returns non-ASCII paths literally (core.quotePath=false)', async () => {
      // With git's default core.quotePath=true the path would come back
      // dquote-escaped ("\355\225\234...") and never match the literal name
      // the diff view resolves, so the file would be unclickable.
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      writeFileSync(`${repo.path}/한글.txt`, 'korean\n');

      const result = await svc.getUncommittedDiff();
      const paths = [...result.staged, ...result.unstaged].map(s => s.path);
      expect(paths).toContain('한글.txt');
    });

    it('marks an untracked nested git repo with status N (not a plain untracked)', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      // A nested repo git refuses to descend into surfaces as one dir entry
      // with a trailing slash in porcelain output.
      const nested = `${repo.path}/sub`;
      runGit(repo.path, ['init', nested]);
      writeFileSync(`${nested}/x.txt`, 'x\n');

      const result = await svc.getUncommittedDiff();
      const sub = result.unstaged.find(e => e.path === 'sub');
      expect(sub).toBeDefined();
      expect(sub!.status).toBe('N');
    });

    it('reports the new path of a staged rename', async () => {
      commit(repo.path, 'init', { 'old.txt': 'content\n' });
      runGit(repo.path, ['mv', 'old.txt', 'new.txt']);

      const result = await svc.getUncommittedDiff();
      // Staged rename → the new path appears in the staged list.
      expect(result.staged.map(s => s.path)).toContain('new.txt');
    });
  });

  describe('revisions named like a file', () => {
    it('reads stats while a file named HEAD sits in the working tree', async () => {
      commit(repo.path, 'first', { 'HEAD': 'x\n' });
      const stats = await svc.stats();
      expect(stats.byAuthor.length).toBe(1);
    });
  });

  describe('getReflog', () => {
    it('returns reflog entries with hashes and messages', async () => {
      commit(repo.path, 'first');
      commit(repo.path, 'second');
      runGit(repo.path, ['checkout', '-b', 'feature']);
      commit(repo.path, 'on feature');
      runGit(repo.path, ['checkout', 'main']);

      const { entries } = await svc.getReflog(10);
      expect(entries.length).toBeGreaterThan(0);
      // Most recent should be the checkout back to main
      expect(entries[0].message).toMatch(/checkout|moving from feature/i);
      // Each entry should have a non-empty hash
      for (const e of entries) {
        expect(isFullHash(e.hash)).toBe(true);
        expect(e.shortHash.length).toBeGreaterThan(0);
      }
    });

    it('respects the limit parameter', async () => {
      for (let i = 0; i < 10; i++) commit(repo.path, `c${i}`);
      const { entries, hasMore } = await svc.getReflog(3);
      expect(entries.length).toBe(3);
      expect(hasMore).toBe(true);
    });

    it('reads the reflog of a branch named like a folder in the working tree', async () => {
      commit(repo.path, 'first', { 'docs/readme.md': 'x\n' });
      runGit(repo.path, ['branch', 'docs']);

      const { entries } = await svc.getReflog(10, 'docs');
      expect(entries.length).toBe(1);
    });

    it('marks dangling only the commits no ref reaches', async () => {
      const kept = commit(repo.path, 'kept');
      const dropped = commit(repo.path, 'dropped');
      runGit(repo.path, ['reset', '--hard', kept]);

      const { entries } = await svc.getReflog(10);
      const flags = new Map(entries.map(e => [e.hash, e.dangling]));
      expect(flags.get(dropped)).toBe(true);
      expect(flags.get(kept)).toBe(false);
    });

    it('rejects a ref git would read as an option', async () => {
      commit(repo.path, 'first');
      const out = join(repo.path, 'written-by-reflog.txt');
      await expect(svc.getReflog(10, `--output=${out}`)).rejects.toThrow("must not start with '-'");
      expect(existsSync(out)).toBe(false);
    });

    it('rejects a limit that is not a positive whole number', async () => {
      commit(repo.path, 'first');
      await expect(svc.getReflog(-1)).rejects.toThrow('Invalid reflog limit');
      await expect(svc.getReflog(1.5)).rejects.toThrow('Invalid reflog limit');
    });
  });

  describe('diffFiles', () => {
    it('lists files changed between two commits', async () => {
      const c1 = commit(repo.path, 'first', { 'a.txt': 'a\n' });
      commit(repo.path, 'add b', { 'b.txt': 'b\n' });

      const files = await svc.diffFiles(c1, 'HEAD');
      const paths = files.map(f => f.path);
      expect(paths).toContain('b.txt');
    });

    it('reports a rename with its old path and R status', async () => {
      const c1 = commit(repo.path, 'init', { 'old.txt': 'shared content here\n' });
      runGit(repo.path, ['mv', 'old.txt', 'new.txt']);
      commit(repo.path, 'rename');

      const files = await svc.diffFiles(c1, 'HEAD');
      const renamed = files.find(f => f.path === 'new.txt');
      expect(renamed).toBeDefined();
      expect(renamed!.status).toBe('R');
      expect(renamed!.oldPath).toBe('old.txt');
    });
  });

  describe('multiCommitFiles', () => {
    it('lists, in one call, what showCommitFiles lists per commit: a root, a rename and a merge', async () => {
      const root = commit(repo.path, 'init', { 'a.txt': 'line one\nline two\nline three\n' });
      runGit(repo.path, ['checkout', '-b', 'side']);
      const onSide = commit(repo.path, 'side', { 's.txt': 's\n' });
      runGit(repo.path, ['checkout', 'main']);
      runGit(repo.path, ['mv', 'a.txt', 'b.txt']);
      runGit(repo.path, ['commit', '-m', 'rename']);
      const renamed = head(repo.path);
      runGit(repo.path, ['merge', '--no-ff', '-m', 'merge side', 'side']);
      const merge = head(repo.path);
      const hashes = [merge, renamed, onSide, root];
      const exec = (svc as unknown as { exec: (...a: unknown[]) => Promise<string> });
      const realExec = exec.exec.bind(svc);
      const ran: string[][] = [];
      exec.exec = (args, ...rest) => { ran.push(args as string[]); return realExec(args, ...rest); };
      const files = await svc.multiCommitFiles(hashes);
      exec.exec = realExec;
      // One git log lists them all: no per-commit parents or diff.
      expect(ran.filter(a => a[0] !== 'stash')).toEqual([expect.arrayContaining(['log', '--stdin'])]);
      for (const hash of hashes) {
        const own = (await svc.showCommitFiles(hash)).map(f => `${f.status}:${f.oldPath ?? ''}:${f.path}`).sort();
        const listed = files.filter(f => f.commits.some(c => c.commit === hash)).map(f => f.path).sort();
        expect(listed).toEqual(own.map(e => e.split(':')[2]).sort());
      }
      expect(files.find(f => f.path === 'b.txt')!.commits).toEqual([{ commit: renamed, oldPath: 'a.txt' }]);
    });
  });

  describe('multiCommitFileSections', () => {
    it('reads, in one log, the diffs showCommitDiff reads per commit: an edit, a rename, and a root without the file', async () => {
      const root = commit(repo.path, 'init', { 'a.txt': 'line one\nline two\nline three\n' });
      runGit(repo.path, ['checkout', '-b', 'side']);
      commit(repo.path, 'side', { 'b.txt': 'line one\nline two\nline three\nfrom side\n' });
      runGit(repo.path, ['checkout', 'main']);
      runGit(repo.path, ['mv', 'a.txt', 'b.txt']);
      runGit(repo.path, ['commit', '-m', 'rename']);
      const renamed = head(repo.path);
      const edited = commit(repo.path, 'edit', { 'b.txt': 'line one\nline 2\nline three\n' });
      const commits = [{ commit: edited }, { commit: renamed, oldPath: 'a.txt' }, { commit: root, oldPath: undefined }];
      const exec = (svc as unknown as { exec: (...a: unknown[]) => Promise<string> });
      const realExec = exec.exec.bind(svc);
      const ran: string[][] = [];
      exec.exec = (args, ...rest) => { ran.push(args as string[]); return realExec(args, ...rest); };
      const sections = await svc.multiCommitFileSections('b.txt', commits);
      exec.exec = realExec;
      // One log for the diffs, then one blob read per commit: no parents, stash checks or per-commit diffs.
      expect(ran.filter(a => a[0] === 'log' || a[0] === 'diff' || a[0] === 'show')).toEqual([expect.arrayContaining(['log', '--stdin'])]);
      expect(sections.map(s => s.commit)).toEqual([edited, renamed]);
      for (const { commit: hash, diff } of sections) {
        const own = (await svc.showCommitDiff(hash, 'b.txt', hash === renamed ? 'a.txt' : undefined)).find(d => d.file === 'b.txt')!;
        expect(diff).toEqual(own);
      }
    });
  });

  describe('showCommitFiles', () => {
    it('lists files changed in a single commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      const target = commit(repo.path, 'add two', { 'b.txt': 'b\n', 'c.txt': 'c\n' });
      const files = await svc.showCommitFiles(target);
      const paths = files.map(f => f.path);
      expect(paths).toContain('b.txt');
      expect(paths).toContain('c.txt');
    });

    // Without -z git C-quotes these names ("say \"hi\".txt"), and the quoted
    // name opened no diff. Windows doesn't allow `"` in file names.
    it.skipIf(process.platform === 'win32')('lists a file whose name has a quote or a backslash as it is', async () => {
      const root = commit(repo.path, 'init', { 'a.txt': 'a\n' });
      const target = commit(repo.path, 'odd names', { 'say "hi".txt': 'x\n', 'back\\slash.txt': 'y\n' });
      expect((await svc.showCommitFiles(target)).map(f => f.path).sort()).toEqual(['back\\slash.txt', 'say "hi".txt']);
      expect((await svc.diffFiles(root, target)).map(f => f.path).sort()).toEqual(['back\\slash.txt', 'say "hi".txt']);
    });

    it('falls back to --root for the initial commit (no parent)', async () => {
      // The default `hash^..hash` form fails on a root commit because it has
      // no parent. The diff-tree --root fallback path is what makes the first
      // commit's file list show up in the UI.
      const root = commit(repo.path, 'genesis', { 'a.txt': 'a\n', 'b.txt': 'b\n' });
      const files = await svc.showCommitFiles(root);
      const paths = files.map(f => f.path);
      expect(paths).toContain('a.txt');
      expect(paths).toContain('b.txt');
    });

    it('reports a rename within a commit with R status and old path', async () => {
      commit(repo.path, 'init', { 'old.txt': 'shared content here\n' });
      runGit(repo.path, ['mv', 'old.txt', 'new.txt']);
      const target = commit(repo.path, 'rename');

      const renamed = (await svc.showCommitFiles(target)).find(f => f.path === 'new.txt');
      expect(renamed).toBeDefined();
      expect(renamed!.status).toBe('R');
      expect(renamed!.oldPath).toBe('old.txt');
    });

    it('lists what an octopus (3-parent) merge brought in vs its first parent', async () => {
      // The first-parent diff of an octopus merge already contains every side
      // branch's changes. Work done on main after the fork must not appear:
      // the merge did not introduce it (#98).
      commit(repo.path, 'init', { 'shared.txt': 'one\n' });
      runGit(repo.path, ['checkout', '-b', 'side1']);
      commit(repo.path, 'side1 change', { 'from-side1.txt': 's1\n' });
      runGit(repo.path, ['checkout', 'main']);
      runGit(repo.path, ['checkout', '-b', 'side2']);
      commit(repo.path, 'side2 change', { 'from-side2.txt': 's2\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main change', { 'from-main.txt': 'm\n' });
      // Octopus merge of both side branches at once → a 3-parent commit.
      runGit(repo.path, ['merge', '--no-ff', '-m', 'octopus', 'side1', 'side2']);
      const mergeHash = head(repo.path);

      const paths = (await svc.showCommitFiles(mergeHash)).map(f => f.path);
      // Files introduced via the 2nd and 3rd parents must both appear.
      expect(paths).toContain('from-side1.txt');
      expect(paths).toContain('from-side2.txt');
      expect(paths).not.toContain('from-main.txt');
    });
  });

  describe('showCommitDiff', () => {
    it('returns diff hunks for a commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n' });
      const target = commit(repo.path, 'modify', { 'a.txt': 'two\n' });

      const diffs = await svc.showCommitDiff(target, 'a.txt');
      expect(diffs.length).toBeGreaterThan(0);
      const aDiff = diffs.find(d => d.file === 'a.txt');
      expect(aDiff).toBeDefined();
    });

    it('falls back to git show for the initial commit (no parent)', async () => {
      // Same fallback motivation as showCommitFiles above — `hash^..hash`
      // requires a parent. The git-show form handles the root case.
      const root = commit(repo.path, 'genesis', { 'a.txt': 'one\n' });
      const diffs = await svc.showCommitDiff(root, 'a.txt');
      expect(diffs.length).toBeGreaterThan(0);
      expect(diffs[0].file).toBe('a.txt');
    });

    it('filters to a single file when `file` argument given', async () => {
      commit(repo.path, 'init', { 'a.txt': 'one\n', 'b.txt': 'one\n' });
      const target = commit(repo.path, 'modify both', { 'a.txt': 'two\n', 'b.txt': 'two\n' });

      const diffs = await svc.showCommitDiff(target, 'a.txt');
      // Filter to only a.txt; b.txt's change must be absent.
      expect(diffs).toHaveLength(1);
      expect(diffs[0].file).toBe('a.txt');
    });

    it('filters to a single file on a root commit (show fallback path)', async () => {
      const root = commit(repo.path, 'genesis', { 'a.txt': 'one\n', 'b.txt': 'one\n' });
      const diffs = await svc.showCommitDiff(root, 'a.txt');
      expect(diffs).toHaveLength(1);
      expect(diffs[0].file).toBe('a.txt');
    });

    it('shows only what a merge brought in, not the target branch\'s own work (#98)', async () => {
      // Y-shaped history, like a PR merge:
      //   main: init -> only-on-main
      //   side: side-only (forked from init)
      // Merging side into main introduces from-side.txt. from-main.txt was
      // already on main (the first parent), so the merge did not change it,
      // even though it differs from the second parent.
      commit(repo.path, 'init', { 'shared.txt': 'one\n' });
      runGit(repo.path, ['checkout', '-b', 'side']);
      commit(repo.path, 'side-only', { 'from-side.txt': 'side\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'only-on-main', { 'from-main.txt': 'main\n' });
      runGit(repo.path, ['merge', '--no-ff', '-m', 'merge side', 'side']);
      const mergeHash = head(repo.path);

      const paths = (await svc.showCommitFiles(mergeHash)).map(f => f.path);
      expect(paths).toEqual(['from-side.txt']);

      const sideDiff = await svc.showCommitDiff(mergeHash, 'from-side.txt');
      expect(sideDiff.length).toBeGreaterThan(0);
      expect(sideDiff[0].hunks.length).toBeGreaterThan(0);

      // Asking for a file the merge did not touch yields no diff, rather than
      // the file's difference against the second parent.
      expect(await svc.showCommitDiff(mergeHash, 'from-main.txt')).toEqual([]);
    });

    it('flags a binary file with isBinary and no hunks', async () => {
      commit(repo.path, 'init', { 'readme.txt': 'text\n' });
      // NUL bytes make git treat the blob as binary ("Binary files differ").
      // Written + committed by hand because the helper only writes text.
      writeFileSync(`${repo.path}/blob.bin`, Buffer.from([0, 1, 2, 0, 255, 0, 10]));
      runGit(repo.path, ['add', '-A']);
      runGit(repo.path, ['commit', '-m', 'add binary']);
      const target = head(repo.path);

      const diff = (await svc.showCommitDiff(target, 'blob.bin')).find(d => d.file === 'blob.bin');
      expect(diff).toBeDefined();
      expect(diff!.isBinary).toBe(true);
      expect(diff!.hunks).toHaveLength(0);
    });
  });

  describe('diffCommits', () => {
    it('returns diff between two commits', async () => {
      const c1 = commit(repo.path, 'first', { 'a.txt': 'one\n' });
      const c2 = commit(repo.path, 'second', { 'a.txt': 'two\n' });
      const diffs = await svc.diffCommits(c1, c2);
      expect(diffs.length).toBeGreaterThan(0);
      expect(diffs[0].file).toBe('a.txt');
    });
  });

  describe('diffCommitToWorking', () => {
    it('returns diff between a past commit and current working tree', async () => {
      const c1 = commit(repo.path, 'first', { 'a.txt': 'one\n' });
      commit(repo.path, 'second', { 'a.txt': 'two\n' });
      writeFileSync(`${repo.path}/a.txt`, 'three\n');

      const diffs = await svc.diffCommitToWorking(c1);
      // Should reflect both the c2 change and the unstaged change vs c1.
      expect(diffs.length).toBeGreaterThan(0);
      expect(diffs[0].file).toBe('a.txt');
    });
  });

  describe('isRemoteBranch', () => {
    it('returns true for refs prefixed with a known remote', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['remote', 'add', 'origin', 'https://example.com/r.git']);
      // Manually create a fake remote tracking ref
      runGit(repo.path, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      expect(await svc.isRemoteBranch('origin/main')).toBe(true);
    });

    it('returns false for plain branch names', async () => {
      commit(repo.path, 'init');
      expect(await svc.isRemoteBranch('main')).toBe(false);
    });

    it('returns false when no slash', async () => {
      commit(repo.path, 'init');
      expect(await svc.isRemoteBranch('anything')).toBe(false);
    });
  });

  describe('getRemoteUrl', () => {
    it('returns the configured fetch URL', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['remote', 'add', 'origin', 'https://example.com/r.git']);
      const url = await svc.getRemoteUrl('origin');
      expect(url).toBe('https://example.com/r.git');
    });

    it('throws for an unknown remote', async () => {
      commit(repo.path, 'init');
      await expect(svc.getRemoteUrl('nope')).rejects.toThrow();
    });
  });

  describe('getRemoteWebSourceUrl', () => {
    it('ignores an insteadOf rewrite that swaps in an SSH-only host (#127)', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['remote', 'add', 'origin', 'git@gitlab.example.com:my/project.git']);
      runGit(repo.path, ['config', 'url.git@gitlab-ssh.example.com:.insteadOf', 'git@gitlab.example.com:']);
      expect(await svc.getRemoteUrl('origin')).toBe('git@gitlab-ssh.example.com:my/project.git');
      expect(await svc.getRemoteWebSourceUrl('origin')).toBe('git@gitlab.example.com:my/project.git');
    });

    it('uses the rewritten URL when the configured one is an insteadOf shorthand', async () => {
      commit(repo.path, 'init');
      runGit(repo.path, ['remote', 'add', 'origin', 'gh:acme/widgets']);
      runGit(repo.path, ['config', 'url.https://github.com/.insteadOf', 'gh:']);
      expect(await svc.getRemoteWebSourceUrl('origin')).toBe('https://github.com/acme/widgets');
    });

    it('throws for an unknown remote', async () => {
      commit(repo.path, 'init');
      await expect(svc.getRemoteWebSourceUrl('nope')).rejects.toThrow();
    });
  });

  describe('formatPatch', () => {
    it('returns a unified patch for a commit', async () => {
      commit(repo.path, 'init');
      const target = commit(repo.path, 'add file', { 'a.txt': 'a\n' });
      const patch = await svc.formatPatch(target);
      expect(patch).toContain('From ' + target);
      expect(patch).toContain('Subject: [PATCH] add file');
      expect(patch).toContain('+a');
    });

    it('restricts the patch to the given paths', async () => {
      commit(repo.path, 'init');
      const target = commit(repo.path, 'change two files', {
        'a.txt': 'a\n',
        'b.txt': 'b\n',
      });
      const patch = await svc.formatPatch(target, ['a.txt']);
      expect(patch).toContain('a/a.txt');
      expect(patch).not.toContain('a/b.txt');
    });

    describe('of a merge commit', () => {
      let merge: string;

      beforeEach(() => {
        commit(repo.path, 'init', { 'a.txt': 'a\n' });
        runGit(repo.path, ['checkout', '-b', 'side']);
        commit(repo.path, 'side work', { 'side.txt': 'side\n', 'other.txt': 'other\n' });
        runGit(repo.path, ['checkout', 'main']);
        commit(repo.path, 'main work', { 'a.txt': 'main\n' });
        runGit(repo.path, ['merge', '--no-ff', '-m', 'merge side', 'side']);
        merge = runGit(repo.path, ['rev-parse', 'HEAD']).trim();
      });

      it('exports what the merge brought in, applicable with git am', async () => {
        const patch = await svc.formatPatch(merge);
        expect(patch).toContain('From ' + merge);
        expect(patch).toContain('Subject: [PATCH] merge side');
        expect(patch).not.toContain('main work');

        runGit(repo.path, ['reset', '--hard', 'HEAD~1']);
        runGit(repo.path, ['am'], patch);
        expect(runGit(repo.path, ['rev-parse', 'HEAD^{tree}'])).toBe(runGit(repo.path, ['rev-parse', `${merge}^{tree}`]));
      });

      it('restricts it to the given paths instead of exporting another commit', async () => {
        const patch = await svc.formatPatch(merge, ['side.txt']);
        expect(patch).toContain('From ' + merge);
        expect(patch).toContain('b/side.txt');
        expect(patch).not.toContain('other.txt');
      });
    });
  });

  describe('getImageBase64', () => {
    it('round-trips a binary file through git show', async () => {
      // A small PNG-shaped byte buffer is enough; we only care about
      // base64 round-trip integrity, not image validity.
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00]);
      writeFileSync(`${repo.path}/icon.png`, bytes);
      runGit(repo.path, ['add', 'icon.png']);
      runGit(repo.path, ['commit', '-m', 'add icon']);

      const b64 = await svc.getImageBase64('HEAD', 'icon.png');
      expect(Buffer.from(b64, 'base64').equals(bytes)).toBe(true);
    });

    it('throws GitError when file does not exist at the ref', async () => {
      commit(repo.path, 'init');
      await expect(svc.getImageBase64('HEAD', 'missing.png')).rejects.toThrow();
    });
  });

  describe('signature status', () => {
    // Generating a real GPG/SSH key in CI is impractical, so these cover the
    // unsigned ("none") path against real git; the G/unverified mapping is
    // exercised by the git-parser unit tests.
    it('getCommitSignature reports "none" for an unsigned commit', async () => {
      const tip = commit(repo.path, 'unsigned', { 'a.txt': '1\n' });
      const sig = await svc.getCommitSignature(tip);
      expect(sig.status).toBe('none');
    });

    it('getSignatureStatuses reports "none" for unsigned commits', async () => {
      const h1 = commit(repo.path, 'c1', { 'a.txt': '1\n' });
      const h2 = commit(repo.path, 'c2', { 'a.txt': '2\n' });
      expect(await svc.getSignatureStatuses([h1, h2])).toEqual({ [h1]: 'none', [h2]: 'none' });
    });

    it('getSignatureStatuses skips a hash missing from the repo and keeps the rest', async () => {
      const h1 = commit(repo.path, 'c1', { 'a.txt': '1\n' });
      const missing = 'deadbeef'.repeat(5);
      expect(await svc.getSignatureStatuses([h1, missing])).toEqual({ [h1]: 'none' });
    });

    it('getSignatureStatuses returns {} for an empty list', async () => {
      expect(await svc.getSignatureStatuses([])).toEqual({});
    });

    it('log never carries signatureStatus', async () => {
      commit(repo.path, 'c', { 'a.txt': '1\n' });
      const commits = await svc.log();
      expect('signatureStatus' in commits[0]).toBe(false);
    });
  });

  describe('defaultBranch', () => {
    // Removed even when an assertion fails.
    let remote: TempRepo | undefined;
    afterEach(() => { remote?.cleanup(); remote = undefined; });

    it('resolves origin/HEAD to its local branch name', async () => {
      commit(repo.path, 'init', { 'a.txt': '1\n' });
      // 별도 bare 원격을 만들고 origin/HEAD를 설정
      remote = createTempRepo({ bare: true });
      runGit(repo.path, ['remote', 'add', 'origin', remote.path]);
      runGit(repo.path, ['push', '-u', 'origin', currentBranch(repo.path)]);
      runGit(repo.path, ['remote', 'set-head', 'origin', '-a']);

      const result = await svc.defaultBranch();
      expect(result).toBe(currentBranch(repo.path));
    });

    it('ignores a local branch named like origin/HEAD\'s target', async () => {
      commit(repo.path, 'init', { 'a.txt': '1\n' });
      remote = createTempRepo({ bare: true });
      const branch = currentBranch(repo.path);
      runGit(repo.path, ['remote', 'add', 'origin', remote.path]);
      runGit(repo.path, ['push', '-u', 'origin', branch]);
      runGit(repo.path, ['remote', 'set-head', 'origin', '-a']);
      // With a local `origin/<branch>`, `symbolic-ref --short` answers the
      // disambiguated `remotes/origin/<branch>`; cutting at the first '/'
      // then picked that local branch instead of `<branch>`.
      runGit(repo.path, ['branch', `origin/${branch}`]);

      const result = await svc.defaultBranch();
      expect(result).toBe(branch);
    });

    it('falls back to local main/master/develop when no origin/HEAD', async () => {
      commit(repo.path, 'init', { 'a.txt': '1\n' });
      // 현재 브랜치를 master로, 그리고 develop 생성. main 없음.
      runGit(repo.path, ['branch', '-m', 'master']);
      runGit(repo.path, ['branch', 'develop']);

      const result = await svc.defaultBranch();
      expect(result).toBe('master'); // main 없음 → master 우선
    });

    it('returns null when no candidate exists', async () => {
      commit(repo.path, 'init', { 'a.txt': '1\n' });
      runGit(repo.path, ['branch', '-m', 'work']); // main/master/develop 모두 아님, 원격 없음
      const result = await svc.defaultBranch();
      expect(result).toBeNull();
    });
  });
});

describe('GitService integration — ignoredPaths', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'base', { '.gitignore': 'tmp/\n*.log\n' });
    // Tracked although the patterns match it.
    writeFileSync(join(repo.path, 'kept.log'), 'tracked anyway\n');
    runGit(repo.path, ['add', '-f', 'kept.log']);
    runGit(repo.path, ['commit', '-m', 'force-add a log']);
  });
  afterEach(() => repo.cleanup());

  it('names the ignored paths, leaving tracked files and the rest out', async () => {
    const ignored = await svc.ignoredPaths(['tmp/a.bin', 'build.log', 'src/a.ts', 'kept.log', 'dir with space/x.log']);
    expect([...ignored].sort()).toEqual(['build.log', 'dir with space/x.log', 'tmp/a.bin']);
  });

  it('is empty when nothing is ignored', async () => {
    expect((await svc.ignoredPaths(['src/a.ts'])).size).toBe(0);
    expect((await svc.ignoredPaths([])).size).toBe(0);
  });
});
