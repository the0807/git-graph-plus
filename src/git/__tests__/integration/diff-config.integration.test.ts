import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, symlinkSync, unlinkSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, runGit, writeFile } from './helpers';

// The user's diff config must not change the shape of the patches GitDiff
// parses or hands back to `git apply`.
describe('GitService integration — diffs under user diff config', () => {
  let repo: TempRepo;
  let svc: GitService;
  let hash: string;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'base', { 'f.txt': 'one\ntwo\n' });
    hash = commit(repo.path, 'change', { 'f.txt': 'one\nTWO\n' });
  });
  afterEach(() => repo.cleanup());

  it('ignores diff.external', async () => {
    runGit(repo.path, ['config', 'diff.external', 'echo']);
    const [diff] = await svc.showCommitDiff(hash, 'f.txt');
    expect(diff.file).toBe('f.txt');
    expect(diff.hunks).toHaveLength(1);
  });

  it('ignores diff.mnemonicPrefix for working-tree diffs', async () => {
    runGit(repo.path, ['config', 'diff.mnemonicPrefix', 'true']);
    writeFile(repo.path, 'f.txt', 'one\nthree\n');
    const [diff] = await svc.diffCommitToWorking('HEAD', ['f.txt']);
    expect(diff.file).toBe('f.txt');
    expect(diff.content?.newPath).toBe('f.txt');
  });

  it("shows a root commit's and a stash's untracked file under log.showRoot=false", async () => {
    runGit(repo.path, ['config', 'log.showRoot', 'false']);
    const root = runGit(repo.path, ['rev-list', '--max-parents=0', 'HEAD']).trim();
    expect((await svc.showCommitDiff(root, 'f.txt')).map(d => d.file)).toEqual(['f.txt']);
    writeFile(repo.path, 'new.txt', 'n\n');
    runGit(repo.path, ['stash', 'push', '-u', '-q']);
    const stash = runGit(repo.path, ['rev-parse', 'refs/stash']).trim();
    expect((await svc.showCommitDiff(stash, 'new.txt')).map(d => d.file)).toEqual(['new.txt']);
  });

  // Making a symlink needs a privilege on Windows.
  it.skipIf(process.platform === 'win32')("reads a changed symlink's own path, not the file it leads to", async () => {
    symlinkSync('f.txt', join(repo.path, 'link'));
    runGit(repo.path, ['add', 'link']);
    runGit(repo.path, ['commit', '-m', 'link']);
    unlinkSync(join(repo.path, 'link'));
    symlinkSync('./f.txt', join(repo.path, 'link'));
    const [diff] = await svc.diffCommitToWorking('HEAD', ['link']);
    expect(diff.content).toMatchObject({ oldText: 'f.txt', newText: './f.txt' });
  });

  it('reverses a change under diff.noprefix', async () => {
    runGit(repo.path, ['config', 'diff.noprefix', 'true']);
    await svc.reverseCommitChanges(hash, 'f.txt');
    expect(readFileSync(join(repo.path, 'f.txt'), 'utf-8')).toBe('one\ntwo\n');
  });

  it.each(['fix', 'error'])('restores trailing whitespace as it was under apply.whitespace=%s', async (value) => {
    commit(repo.path, 'trailing', { 'w.txt': 'a  \nb\n' });
    const trimmed = commit(repo.path, 'trim', { 'w.txt': 'a\nb\n' });
    runGit(repo.path, ['config', 'apply.whitespace', value]);
    await svc.reverseCommitChanges(trimmed, 'w.txt');
    expect(readFileSync(join(repo.path, 'w.txt'), 'utf-8')).toBe('a  \nb\n');
  });

  it('exports a patch with a/ b/ prefixes under diff.noprefix', async () => {
    runGit(repo.path, ['config', 'diff.noprefix', 'true']);
    const patch = await svc.formatPatch(hash);
    expect(patch).toContain('--- a/f.txt\n+++ b/f.txt\n');
  });

  it('shows and reverses the stored text of a file with a textconv driver', async () => {
    writeFile(repo.path, '.gitattributes', '*.txt diff=upper\n');
    runGit(repo.path, ['config', 'diff.upper.textconv', 'tr a-z A-Z <']);
    const [diff] = await svc.showCommitDiff(hash, 'f.txt');
    const lines = diff.hunks[0].lines.map(l => l.content);
    expect(lines).toContain('two');
    await svc.reverseCommitChanges(hash, 'f.txt');
    expect(readFileSync(join(repo.path, 'f.txt'), 'utf-8')).toBe('one\ntwo\n');
  });

  it.each(['log', 'diff'])('shows a submodule bump as its pointer change under diff.submodule=%s', async (value) => {
    const sub = createTempRepo();
    try {
      const before = commit(sub.path, 'one', { 's.txt': '1\n' });
      runGit(repo.path, ['-c', 'protocol.file.allow=always', 'submodule', 'add', sub.path, 'mod']);
      commit(repo.path, 'add submodule');
      const mod = join(repo.path, 'mod');
      writeFile(mod, 's.txt', '2\n');
      runGit(mod, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-am', 'two']);
      const after = runGit(mod, ['rev-parse', 'HEAD']).trim();
      const bump = commit(repo.path, 'bump', {});
      runGit(repo.path, ['config', 'diff.submodule', value]);

      const diffs = await svc.showCommitDiff(bump, 'mod');
      expect(diffs.map(d => d.file)).toEqual(['mod']);
      expect(diffs[0].hunks[0].lines.map(l => l.content)).toEqual([`Subproject commit ${before}`, `Subproject commit ${after}`]);
    } finally {
      sub.cleanup();
    }
  });
});
