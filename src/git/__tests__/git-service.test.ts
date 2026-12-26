import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GitService, GitError } from '../git-service';
import { mockExec, seedRemoteNames } from './git-service.helpers';
import * as gitBinary from '../git-binary';
import type { RebaseAction } from '../types';

// Every push flag that depends on git's version sees a recent git, whatever
// is installed here; a test that needs another version overrides it once.
beforeEach(() => { vi.spyOn(gitBinary, 'getGitVersion').mockResolvedValue([2, 50, 0]); });
afterEach(() => { vi.restoreAllMocks(); });

describe('GitService', () => {
  let service: GitService;

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
  });

  describe('stash commit validation', () => {
    it('rejects what is not a full commit hash', async () => {
      for (const hash of ['', '-x', 'stash@{0}', 'abc1234']) {
        await expect(service.stashApply(hash)).rejects.toThrow('Invalid stash commit');
        await expect(service.stashPop(hash)).rejects.toThrow('Invalid stash commit');
        await expect(service.stashDrop(hash)).rejects.toThrow('Invalid stash commit');
      }
    });

    it('stashApply accepts a full hash', async () => {
      mockExec(service, async () => '');
      await expect(service.stashApply('a'.repeat(40))).resolves.toBeUndefined();
    });
  });

  describe('ref safety validation', () => {
    it('refuses a ref, remote, path or URL starting with -, which git would take as an option', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      const attempts: Record<string, () => Promise<unknown>> = {
        checkout: () => service.checkout('-foo'),
        merge: () => service.merge('--hack'),
        rebase: () => service.rebase('-upload-pack=attacker'),
        cherryPick: () => service.cherryPick('-foo'),
        revert: () => service.revert('-foo'),
        commitFixup: () => service.commitFixup('-foo'),
        commitSquash: () => service.commitSquash('-foo'),
        commitAmendFixup: () => service.commitAmendFixup('-foo', 'msg'),
        reset: () => service.reset('-foo', 'hard'),
        interactiveRebase: () => service.interactiveRebase('--hack', []),
        'fetch remote': () => service.fetch('--upload-pack=x'),
        'pull remote': () => service.pull('-o', 'main'),
        'pull branch': () => service.pull('origin', '--rebase=x'),
        'push remote': () => service.push('--receive-pack=x', 'main'),
        'push branch': () => service.push('origin', '-f'),
        'worktreeAdd path': () => service.worktreeAdd('--lock', 'main'),
        'worktreeAdd branch': () => service.worktreeAdd('/tmp/wt', '-foo'),
        'worktreeAdd newBranch': () => service.worktreeAdd('/tmp/wt', undefined, '-foo'),
        worktreeRemove: () => service.worktreeRemove('-f'),
        'log branches': () => service.log({ branches: ['-foo'] }),
        diffCommits: () => service.diffCommits('-foo', 'HEAD'),
        'addRemote url': () => service.addRemote('origin', '--upload-pack=attacker'),
        'setRemoteUrl name': () => service.setRemoteUrl('-x', 'https://example.com/r.git'),
        'setRemoteUrl url': () => service.setRemoteUrl('origin', '--upload-pack=attacker'),
        'setUpstream remote': () => service.setUpstream('main', '-foo', 'main'),
        bisectStart: () => service.bisectStart('-foo'),
        bisectGood: () => service.bisectGood('-foo'),
        deleteRemoteBranch: () => service.deleteRemoteBranch('-foo'),
        'pushTag remote': () => service.pushTag('v1.0', '-foo'),
      };
      for (const [name, attempt] of Object.entries(attempts)) {
        await expect(attempt(), name).rejects.toThrow(/start(ing)? with '-'/);
      }
      expect(calls).toEqual([]);
    });

    it('commitAmendFixup rejects an empty message', async () => {
      await expect(service.commitAmendFixup('abc1234', '  \n ')).rejects.toThrow('must not be empty');
    });

    it('checkout rejects empty ref', async () => {
      await expect(service.checkout('')).rejects.toThrow('Invalid ref');
    });

    it('checkout passes --merge or --force only when asked to', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.checkout('main');
      await service.checkout('main', { merge: true });
      await service.checkout('main', { force: true });
      expect(calls.map(args => args.filter(a => a === '--merge' || a === '--force' || a === 'main')))
        .toEqual([['main'], ['--merge', 'main'], ['--force', 'main']]);
    });

    it('interactiveRebase accepts normal base', async () => {
      // Avoid actually running the spawn/rebase; just verify the ref check passes and
      // the action validator catches a bad action before spawn. The cast stands
      // in for a webview that sends something the type doesn't allow.
      await expect(service.interactiveRebase('main', [{ action: 'nope' as RebaseAction, hash: 'abc123', subject: 'test' }]))
        .rejects.toThrow('Invalid rebase action');
    });

    it('refuses a file path outside the repo, or an empty one', async () => {
      const readers: Record<string, (path: string) => Promise<unknown>> = {
        getImageBase64: path => service.getImageBase64('main', path),
        fileExistsAtRef: path => service.fileExistsAtRef('HEAD', path),
        stageFile: path => service.stageFile(path),
      };
      for (const [name, read] of Object.entries(readers)) {
        for (const path of ['/etc/passwd', 'C:\\secret.png', '../outside', 'src/../../../etc']) {
          await expect(read(path), `${name} ${path}`).rejects.toThrow('Unsafe path');
        }
        await expect(read(''), `${name}, empty`).rejects.toThrow('Invalid path');
      }
    });

    it('accepts a normal relative path, dots in its name included', async () => {
      mockExec(service, async () => '');
      await expect(service.fileExistsAtRef('HEAD', 'src/app.ts')).resolves.toBe(true);
      await expect(service.fileExistsAtRef('HEAD', 'src/file.name.ts')).resolves.toBe(true);
    });
  });

  describe('cherry-pick command construction', () => {
    it('checks every picked commit for a merge in one git call (#99)', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        return args[0] === 'rev-list' ? 'bbbbbbb\n' : '';
      });

      await service.cherryPick(['aaaaaaa', 'bbbbbbb', 'ccccccc']);

      expect(calls.filter(c => c[0] !== 'cherry-pick')).toEqual([
        ['rev-list', '--no-walk', '--min-parents=2', 'aaaaaaa', 'bbbbbbb', 'ccccccc', '--'],
      ]);
      expect(calls.find(c => c[0] === 'cherry-pick')).toEqual(['cherry-pick', '-m', '1', 'aaaaaaa', 'bbbbbbb', 'ccccccc']);
    });
  });

  describe('revert command construction', () => {
    function mockWithParents(parents: string) {
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        // anyMergeCommit: rev-list --no-walk --min-parents=2 lists the hash only for a merge
        if (args[0] === 'rev-list' && args.includes('--min-parents=2')) {
          return parents.split(' ').length > 1 ? `${args[args.length - 2]}\n` : '';
        }
        return '';
      });
      return calls;
    }

    it('reverts a non-merge commit without a mainline', async () => {
      const calls = mockWithParents('parent1');

      await service.revert('abc1234');
      const revertCall = calls.find(c => c[0] === 'revert');
      expect(revertCall).toEqual(['revert', 'abc1234']);
    });

    it('reverts a merge commit with mainline -m 1 (#99)', async () => {
      const calls = mockWithParents('parent1 parent2');

      await service.revert('47ad415');
      const revertCall = calls.find(c => c[0] === 'revert');
      // Without -m, git fails: "commit ... is a merge but no -m option was given."
      expect(revertCall).toEqual(['revert', '-m', '1', '47ad415']);
    });

    it('keeps --no-commit and mainline -m 1 when reverting a merge', async () => {
      const calls = mockWithParents('parent1 parent2 parent3');

      await service.revert('47ad415', { noCommit: true });
      const revertCall = calls.find(c => c[0] === 'revert');
      expect(revertCall).toEqual(['revert', '--no-commit', '-m', '1', '47ad415']);
    });
  });

  describe('getOperationState', () => {
    it('reads MERGE_HEAD, CHERRY_PICK_HEAD and REVERT_HEAD with one git call', async () => {
      const svc = new GitService('/tmp/no-such-repo');
      const calls: string[][] = [];
      mockExec(svc, async (args: string[]) => {
        calls.push(args);
        return 'MERGE_HEAD missing\nabc123 commit 200\nREVERT_HEAD missing\n';
      });
      expect(await svc.getOperationState()).toEqual({ type: 'cherry-pick' });
      expect(calls).toEqual([['cat-file', '--batch-check']]);
    });
  });

  describe('merge / push / fetch / rebase / stashSave option flags', () => {
    let calls: string[][];
    beforeEach(() => {
      calls = [];
      seedRemoteNames(service, []);
      mockExec(service, async (args) => { calls.push(args); return ''; });
    });

    it('merge passes --ff-only', async () => {
      await service.merge('main', { ffOnly: true });
      expect(calls[0]).toContain('--ff-only');
    });

    it('merge passes --squash, checks something is staged, then commits via separate exec', async () => {
      mockExec(service, async (args) => {
        calls.push(args);
        // `diff --cached --quiet` exits 1 once the squash staged changes.
        if (args[0] === 'diff' && calls.some(c => c[0] === 'merge')) throw new GitError('', 1, args);
        return '';
      });
      await expect(service.merge('feature', { squash: true })).resolves.toBe('merged');
      expect(calls[0]).toEqual(['diff', '--cached', '--quiet']);
      expect(calls[1]).toContain('--squash');
      expect(calls[2]).toEqual(['diff', '--cached', '--quiet']);
      expect(calls[3]).toEqual(['commit', '--cleanup=whitespace', '--no-edit']);
    });

    it('commitFixup runs commit --fixup <hash>', async () => {
      await service.commitFixup('abc1234');
      expect(calls[0]).toEqual(['commit', '--fixup', 'abc1234']);
    });

    it('commitSquash runs commit --squash <hash>', async () => {
      await service.commitSquash('abc1234');
      expect(calls[0]).toEqual(['commit', '--squash', 'abc1234']);
    });

    it('push passes --force when force=force', async () => {
      await service.push('origin', 'main', { force: 'force' });
      expect(calls[0]).toContain('--force');
      expect(calls[0]).not.toContain('--force-with-lease');
    });

    it('push passes --force-with-lease and --force-if-includes when force=with-lease', async () => {
      // An autofetch keeps the lease's remote-tracking ref current, so the
      // lease alone would overwrite commits never seen locally.
      await service.push('origin', 'main', { force: 'with-lease' });
      expect(calls[0].slice(0, 3)).toEqual(['push', '--force-with-lease', '--force-if-includes']);
      expect(calls[0]).not.toContain('--force');
    });

    it('push leaves out --force-if-includes when git is older than 2.30', async () => {
      vi.spyOn(gitBinary, 'getGitVersion').mockResolvedValueOnce([2, 29, 9]);
      await service.push('origin', 'main', { force: 'with-lease' });
      expect(calls[0].slice(0, 3)).toEqual(['push', '--force-with-lease', 'origin']);
    });

    it("push leaves out --force-if-includes when git's version can't be read", async () => {
      vi.spyOn(gitBinary, 'getGitVersion').mockResolvedValueOnce(null);
      await service.push('origin', 'main', { force: 'with-lease' });
      expect(calls[0].slice(0, 3)).toEqual(['push', '--force-with-lease', 'origin']);
    });

    it('push uses refs/heads/<branch> refspec to disambiguate tag/branch collisions', async () => {
      await service.push('origin', 'main');
      expect(calls[0]).toContain('refs/heads/main');
      expect(calls[0]).not.toContain('main'); // bare 'main' would be ambiguous
    });

    it('fetch --all when no remote given', async () => {
      await service.fetch();
      expect(calls.at(-1)).toContain('--all');
      expect(calls.at(-1)).toContain('--progress');
    });

    it('fetch passes --prune', async () => {
      await service.fetch('origin', { prune: true });
      expect(calls.at(-1)).toContain('--prune');
    });

    it('rebase passes --autostash, or --no-autostash for an explicit false', async () => {
      await service.rebase('main', { autostash: true });
      expect(calls[0]).toContain('--autostash');
      await service.rebase('main', { autostash: false });
      expect(calls[1]).toContain('--no-autostash');
      await service.rebase('main');
      expect(calls[2]).not.toContain('--no-autostash');
    });

    it('stashSave passes -m, --include-untracked, --keep-index', async () => {
      await service.stashSave('wip', true, true);
      expect(calls[0]).toContain('-m');
      expect(calls[0]).toContain('wip');
      expect(calls[0]).toContain('--include-untracked');
      expect(calls[0]).toContain('--keep-index');
    });

    it('worktreeAdd passes -b for newBranch', async () => {
      await service.worktreeAdd('/tmp/wt', undefined, 'new-branch');
      expect(calls[0]).toContain('-b');
      expect(calls[0]).toContain('new-branch');
    });

    it('worktreeRemove passes --force when force=true', async () => {
      await service.worktreeRemove('/tmp/wt', true);
      expect(calls[0]).toContain('--force');
    });

    it('createTag (annotated) passes -a -m', async () => {
      await service.createTag('v1.0', undefined, 'release notes');
      expect(calls[0]).toContain('-a');
      expect(calls[0]).toContain('-m');
      expect(calls[0]).toContain('release notes');
    });
  });

  describe('warning handler', () => {
    it('routes warnings through registered handler', () => {
      const received: string[] = [];
      service.setWarningHandler(m => received.push(m));
      (service as any).warn('disk on fire');
      expect(received).toEqual(['disk on fire']);
    });

    it('survives a throwing warning handler', () => {
      service.setWarningHandler(() => { throw new Error('handler boom'); });
      // Must not propagate — warn() is called from inside git commands and a
      // throwing handler would otherwise abort the surrounding git call.
      expect(() => (service as any).warn('test')).not.toThrow();
    });

    it('setWarningHandler(null) silences future warnings', async () => {
      let calls = 0;
      service.setWarningHandler(() => { calls++; });
      mockExec(service, async (args) => { throw new GitError('catastrophic', 1, args); });
      await service.lfsLsFiles();
      expect(calls).toBe(1);
      service.setWarningHandler(null);
      await service.lfsLsFiles();
      expect(calls).toBe(1);
    });
  });

  describe('stageFile', () => {
    it('passes -- before the path to prevent flag injection', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });

      await service.stageFile('src/foo.ts');
      expect(calls[0]).toEqual(['add', '--', ':(literal)src/foo.ts']);
    });

    it('stages a file whose name starts with - after -- and as a literal path', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.stageFile('-A');
      expect(calls[0]).toEqual(['add', '--', ':(literal)-A']);
    });
  });

  describe('worktreeAdd argument ordering', () => {
    it('places start-point ref after the path when both branch and newBranch are given', async () => {
      // `git worktree add -b <newBranch> <path> <branch>` creates <newBranch>
      // pointing at <branch> as the start point. The trailing ref must stay
      // after the path or git interprets it as the path.
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.worktreeAdd('/tmp/wt', 'origin/main', 'feature');
      expect(calls[0]).toEqual(['worktree', 'add', '-b', 'feature', '/tmp/wt', 'origin/main']);
    });

    it('omits -b when only branch is given (checkout existing branch)', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.worktreeAdd('/tmp/wt', 'main');
      expect(calls[0]).toEqual(['worktree', 'add', '/tmp/wt', 'main']);
    });
  });
});

describe('GitService.rootPath', () => {
  it('returns the path passed to the constructor', () => {
    const s = new GitService('/some/path');
    expect(s.rootPath).toBe('/some/path');
  });
});

describe('GitService.stashRestoreFiles', () => {
  const STASH = 'a'.repeat(40);
  let svc: GitService;
  beforeEach(() => { svc = new GitService('/tmp/repo'); });

  it('runs git restore with the stash source and paths', async () => {
    const exec = vi.spyOn(svc as any, 'exec').mockImplementation(async (...a: unknown[]) => {
      const args = a[0] as string[];
      if (args[0] === 'rev-parse') throw new Error('no untracked snapshot');
      if (args[0] === 'ls-tree') return 'src/a.ts\0src/b.ts\0';
      return '';
    });
    await svc.stashRestoreFiles(STASH, ['src/a.ts', 'src/b.ts']);
    expect(exec).toHaveBeenCalledWith([
      'restore', `--source=${STASH}`, '--', ':(literal)src/a.ts', ':(literal)src/b.ts',
    ]);
  });

  it('splits a long path list over several ls-tree and restore runs (Windows command-line limit)', async () => {
    const paths = Array.from({ length: 400 }, (_, i) => `src/some/fairly/deep/folder/file-${String(i).padStart(4, '0')}.ts`);
    const restores: string[][] = [];
    const listings: string[][] = [];
    mockExec(svc, async (args) => {
      if (args[0] === 'rev-parse') throw new Error('no untracked snapshot');
      if (args[0] === 'ls-tree') {
        const batch = args.slice(args.indexOf('--') + 1);
        listings.push(batch);
        return batch.join('\0') + '\0';
      }
      if (args[0] === 'restore') restores.push(args.slice(args.indexOf('--') + 1));
      return '';
    });
    await svc.stashRestoreFiles(STASH, paths);
    expect(listings.length).toBeGreaterThan(1);
    expect(listings.flat()).toEqual(paths);
    expect(restores.length).toBeGreaterThan(1);
    expect(restores.flat()).toEqual(paths.map(p => `:(literal)${p}`));
    for (const batch of restores) expect(batch.join(' ').length).toBeLessThan(10_000);
  });

  it('rejects a bad hash, no paths, or a path outside the repo', async () => {
    await expect(svc.stashRestoreFiles('-x', ['a.ts'])).rejects.toThrow('Invalid stash commit');
    await expect(svc.stashRestoreFiles(STASH, [])).rejects.toThrow('No paths');
    await expect(svc.stashRestoreFiles(STASH, ['../escape'])).rejects.toThrow('Unsafe path');
  });
});

describe('GitService.continueOperation', () => {
  it('marks a long list of conflicted files resolved in several adds (Windows command-line limit)', async () => {
    const svc = new GitService('/tmp/repo');
    const files = Array.from({ length: 400 }, (_, i) => `src/some/fairly/deep/folder/file-${String(i).padStart(4, '0')}.ts`);
    const adds: string[][] = [];
    mockExec(svc, async (args) => {
      if (args[0] === 'diff') return files.join('\0') + '\0';
      if (args[0] === 'add') adds.push(args.slice(args.indexOf('--') + 1));
      if (args[0] === 'cat-file') return 'MERGE_HEAD missing\nCHERRY_PICK_HEAD missing\nREVERT_HEAD missing\n';
      return '';
    });
    await svc.continueOperation();
    expect(adds.length).toBeGreaterThan(1);
    expect(adds.flat()).toEqual(files.map(f => `:(literal)${f}`));
  });
});
