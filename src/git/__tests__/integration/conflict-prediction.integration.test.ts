import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitError, GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, head, runGit } from './helpers';

describe('GitService integration — conflict prediction', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  describe('predictConflicts', () => {
    it('reports no conflict for non-overlapping changes', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left adds b', { 'b.txt': 'b\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main adds c', { 'c.txt': 'c\n' });

      const result = await svc.predictConflicts(head(repo.path), 'left');
      expect(result.hasConflict).toBe(false);
      expect(result.files).toEqual([]);
    });

    it('reports conflicting files', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left edit', { 'a.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      const result = await svc.predictConflicts(head(repo.path), 'left');
      expect(result.hasConflict).toBe(true);
      expect(result.files).toContain('a.txt');
    });

    it('reports a conflicting non-ASCII path literally', async () => {
      // merge-tree now runs through exec (core.quotePath=false), so a Korean
      // filename comes back as a literal UTF-8 path, not a dquote-escaped one.
      commit(repo.path, 'init', { '한글.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'left']);
      commit(repo.path, 'left edit', { '한글.txt': 'left\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { '한글.txt': 'main\n' });

      const result = await svc.predictConflicts(head(repo.path), 'left');
      expect(result.hasConflict).toBe(true);
      expect(result.files).toContain('한글.txt');
    });
  });

  describe('predictCherryPickConflicts', () => {
    // topic: add f.txt, then edit it. Picking only the edit onto main (which
    // never had f.txt) is a modify/delete conflict; picking both in order is not.
    function setupTopic(): { add: string; edit: string } {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'add f', { 'f.txt': 'one\n' });
      const add = head(repo.path);
      commit(repo.path, 'edit f', { 'f.txt': 'two\n' });
      const edit = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main work', { 'm.txt': 'm\n' });
      return { add, edit };
    }

    it('replays the selection in order, so a commit building on an earlier one is clean', async () => {
      const { add, edit } = setupTopic();
      expect(await svc.predictCherryPickConflicts([add, edit])).toEqual({ hasConflict: false, files: [] });
    });

    it('flags a commit whose prerequisite is not picked', async () => {
      const { edit } = setupTopic();
      const result = await svc.predictCherryPickConflicts([edit]);
      expect(result.hasConflict).toBe(true);
      expect(result.files).toEqual(['f.txt']);
    });

    it('detects a conflict with HEAD for a single commit', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edit', { 'a.txt': 'topic\n' });
      const pick = head(repo.path);
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });
      expect((await svc.predictCherryPickConflicts([pick])).files).toEqual(['a.txt']);
    });
  });

  describe('predictRebaseConflicts', () => {
    it('detects conflict when topic edits same file as base advanced', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edit', { 'a.txt': 'topic\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edit', { 'a.txt': 'main\n' });

      const result = await svc.predictRebaseConflicts('topic', 'main');
      expect(result.hasConflict).toBe(true);
    });

    it('reports the correct path for a modify/delete conflict', async () => {
      // main deletes a file the topic modifies → modify/delete conflict. The
      // prose CONFLICT line for this type embeds commit hashes, so the file
      // name must come from the structured file-info section, not the prose.
      commit(repo.path, 'init', { 'doomed.txt': 'base\n', 'keep.txt': 'k\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edits doomed', { 'doomed.txt': 'edited\n' });
      runGit(repo.path, ['checkout', 'main']);
      runGit(repo.path, ['rm', 'doomed.txt']);
      commit(repo.path, 'main deletes doomed');

      const result = await svc.predictRebaseConflicts('topic', 'main');
      expect(result.hasConflict).toBe(true);
      expect(result.files).toEqual(['doomed.txt']);
    });

    it('skips a topic commit whose change main already has, as git rebase does', async () => {
      commit(repo.path, 'init', { 'a.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      const picked = commit(repo.path, 'topic edit', { 'a.txt': 'x\n' });
      runGit(repo.path, ['checkout', 'main']);
      // An unrelated commit first, so the pick is a new commit, not topic's own.
      commit(repo.path, 'main adds m', { 'm.txt': 'm\n' });
      runGit(repo.path, ['cherry-pick', picked]);
      commit(repo.path, 'main edits further', { 'a.txt': 'y\n' });

      const result = await svc.predictRebaseConflicts('topic', 'main');
      expect(result.hasConflict).toBe(false);
    });

    it('clean rebase reports no conflict', async () => {
      commit(repo.path, 'init', { 'a.txt': 'a\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic adds t', { 't.txt': 't\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main adds m', { 'm.txt': 'm\n' });

      const result = await svc.predictRebaseConflicts('topic', 'main');
      expect(result.hasConflict).toBe(false);
    });

    it('returns no-conflict for a fast-forward (no commits to replay)', async () => {
      // When merge-base equals topic, there are zero commits to rebase, so
      // the function should short-circuit to no-conflict instead of running
      // merge-tree on an empty range.
      commit(repo.path, 'init');
      runGit(repo.path, ['branch', 'topic']);
      // main moves forward; topic stays. From topic's POV the rebase is a no-op.
      commit(repo.path, 'main advance');

      const result = await svc.predictRebaseConflicts('topic', 'main');
      expect(result.hasConflict).toBe(false);
      expect(result.files).toEqual([]);
    });

    it('checks unrelated histories (no merge base) as a whole, as git rebase replays them', async () => {
      // Two unrelated histories (no common ancestor): `git merge-base` exits
      // non-zero, so predictRebaseConflicts goes through the early catch
      // block and runs a single mergeTreeCheck instead of walking commits.
      commit(repo.path, 'main only', { 'main.txt': 'm\n' });
      // Create an orphan branch with no shared history.
      runGit(repo.path, ['checkout', '--orphan', 'orphan']);
      runGit(repo.path, ['rm', '-rf', '.']);
      commit(repo.path, 'orphan only', { 'orphan.txt': 'o\n' });
      runGit(repo.path, ['checkout', 'main']);

      // The two histories touch different files, so the one check finds no conflict.
      const result = await svc.predictRebaseConflicts('orphan', 'main');
      expect(result).toEqual({ hasConflict: false, files: [] });
    });

    it('reports an add/add conflict between unrelated histories', async () => {
      commit(repo.path, 'main only', { 'same.txt': 'main\n' });
      runGit(repo.path, ['checkout', '--orphan', 'orphan']);
      runGit(repo.path, ['rm', '-rf', '.']);
      commit(repo.path, 'orphan only', { 'same.txt': 'orphan\n' });
      runGit(repo.path, ['checkout', 'main']);

      expect(await svc.predictRebaseConflicts('orphan', 'main')).toEqual({ hasConflict: true, files: ['same.txt'] });
    });

    it('stops at the first conflicting commit and reports its files', async () => {
      // Multi-commit topic where the first replayed commit (edits a) already
      // conflicts. A real rebase halts there, so the prediction reports that
      // commit's files rather than walking ahead to b (which the user would
      // only reach after resolving a and running `rebase --continue`).
      commit(repo.path, 'init', { 'a.txt': 'base\n', 'b.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic edits a', { 'a.txt': 'topic-a\n' });
      commit(repo.path, 'topic edits b', { 'b.txt': 'topic-b\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main edits a', { 'a.txt': 'main-a\n' });
      commit(repo.path, 'main edits b', { 'b.txt': 'main-b\n' });

      const result = await svc.predictRebaseConflicts('topic', 'main');
      expect(result.hasConflict).toBe(true);
      expect(result.files).toEqual(['a.txt']);
    });

    it('replays commit by commit on a git whose merge-tree takes only commits (2.40 to 2.44)', async () => {
      commit(repo.path, 'init', { 'base.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'add feat', { 'feat.txt': '1\n' });
      commit(repo.path, 'edit feat', { 'feat.txt': '2\n' });
      commit(repo.path, 'edit feat again', { 'feat.txt': '3\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main moves on', { 'other.txt': 'x\n' });
      const host = svc as unknown as { exec: (args: string[], ...rest: unknown[]) => Promise<string> };
      const exec = host.exec.bind(svc);
      let replayed = 0;
      host.exec = async (args, ...rest) => {
        if (args[0] === 'merge-tree') {
          const ours = args.at(-2)!;
          if (runGit(repo.path, ['cat-file', '-t', ours]).trim() !== 'commit') throw new GitError(`merge-tree: ${ours} - not something we can merge`, 128, args);
          if (args.some(a => a.startsWith('--merge-base='))) replayed++;
        }
        return exec(args, ...rest);
      };
      expect(await svc.predictRebaseConflicts('topic', 'main')).toEqual({ hasConflict: false, files: [] });
      expect(replayed).toBe(3);
    });

    it('does not flag a phantom conflict when a later commit edits a file an earlier commit added', async () => {
      // Regression: the topic adds feat.txt then edits it in the next commit,
      // while main advances on an unrelated file. A real rebase is clean
      // because feat.txt exists once the first commit replays. The old logic
      // probed each commit against the original `onto` (which never had
      // feat.txt) and reported a phantom modify/delete conflict.
      commit(repo.path, 'init', { 'base.txt': 'base\n' });
      runGit(repo.path, ['checkout', '-b', 'topic']);
      commit(repo.path, 'topic adds feat', { 'feat.txt': 'v1\n' });
      commit(repo.path, 'topic edits feat', { 'feat.txt': 'v2\n' });
      runGit(repo.path, ['checkout', 'main']);
      commit(repo.path, 'main unrelated', { 'main.txt': 'm\n' });

      const result = await svc.predictRebaseConflicts('topic', 'main');
      expect(result.hasConflict).toBe(false);
      expect(result.files).toEqual([]);
    });
  });
});
