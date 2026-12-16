import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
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

  it('ignores diff.mnemonicPrefix for working-tree and index diffs', async () => {
    runGit(repo.path, ['config', 'diff.mnemonicPrefix', 'true']);
    writeFile(repo.path, 'f.txt', 'one\nthree\n');
    const unstaged = await svc.getUncommittedFileDiff('f.txt', false);
    expect(unstaged?.file).toBe('f.txt');
    expect(unstaged?.content?.newPath).toBe('f.txt');
    runGit(repo.path, ['add', 'f.txt']);
    const staged = await svc.getUncommittedFileDiff('f.txt', true);
    expect(staged?.file).toBe('f.txt');
  });

  it('reverses a change under diff.noprefix', async () => {
    runGit(repo.path, ['config', 'diff.noprefix', 'true']);
    await svc.reverseCommitChanges(hash, 'f.txt');
    expect(readFileSync(join(repo.path, 'f.txt'), 'utf-8')).toBe('one\ntwo\n');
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
});
