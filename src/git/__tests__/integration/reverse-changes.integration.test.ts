import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, existsSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, head, runGit, writeFile } from './helpers';

// Two edits far enough apart (line 2 and line 14) that git keeps them in
// separate hunks rather than merging them.
const BASE_F = 'alpha\nbeta\ngamma\ndelta\nepsilon\nzeta\neta\ntheta\niota\nkappa\nlambda\nmu\nnu\nxi\nomicron\npi\n';
const CHANGED_F = 'alpha\nbeta2\ngamma\ndelta\nepsilon\nzeta\neta\ntheta\niota\nkappa\nlambda\nmu\nnu\nxi2\nomicron\npi\n';
const BASE_G = 'one\ntwo\nthree\nfour\nfive\n';
const CHANGED_G = 'one\ntwo\nINSERTED-A\nINSERTED-B\nthree\nfour\nfive\n';
// Two edits close enough (line 2 and line 5) that git keeps them in ONE hunk,
// separated by context lines — two distinct change blocks within the hunk.
const BASE_H = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\n';
const CHANGED_H = 'l1\nl2X\nl3\nl4\nl5X\nl6\nl7\nl8\n';

function read(repo: TempRepo, file: string): string {
  return readFileSync(join(repo.path, file), 'utf-8');
}

describe('GitService integration — reverseCommitChanges', () => {
  let repo: TempRepo;
  let svc: GitService;
  let hash: string;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'base', { 'f.txt': BASE_F, 'g.txt': BASE_G, 'h.txt': BASE_H });
    // One commit touching three files: f.txt with two separated hunks, g.txt
    // with a single pure-addition hunk, h.txt with two change regions in one hunk.
    hash = commit(repo.path, 'change', { 'f.txt': CHANGED_F, 'g.txt': CHANGED_G, 'h.txt': CHANGED_H });
  });
  afterEach(() => repo.cleanup());

  it('reverses a whole file back to its pre-commit state in the working tree', async () => {
    await svc.reverseCommitChanges(hash, 'f.txt');
    expect(read(repo, 'f.txt')).toBe(BASE_F);
    // Lands as an unstaged working-tree change, not a commit.
    const status = runGit(repo.path, ['status', '--porcelain', 'f.txt']);
    expect(status.trim()).toBe('M f.txt');
    expect(runGit(repo.path, ['rev-parse', 'HEAD']).trim()).toBe(hash);
  });

  it('undoes a change to a binary file, an added one and a deleted one', async () => {
    const bytes = (...b: number[]) => Buffer.from([0x89, 0x50, 0x00, 0xff, ...b]);
    const path = (f: string) => join(repo.path, f);
    writeFileSync(path('edit.bin'), bytes(1));
    writeFileSync(path('gone.bin'), bytes(2));
    commit(repo.path, 'binaries', {});
    writeFileSync(path('edit.bin'), bytes(3));
    writeFileSync(path('new.bin'), bytes(4));
    rmSync(path('gone.bin'));
    const change = commit(repo.path, 'change binaries', {});

    for (const f of ['edit.bin', 'gone.bin', 'new.bin']) await svc.reverseCommitChanges(change, f);
    expect(readFileSync(path('edit.bin')).equals(bytes(1))).toBe(true);
    expect(readFileSync(path('gone.bin')).equals(bytes(2))).toBe(true);
    expect(existsSync(path('new.bin'))).toBe(false);
  });

  it('reverses a single hunk, leaving the other hunk intact', async () => {
    const diff = (await svc.showCommitDiff(hash, 'f.txt'))[0];
    expect(diff.hunks.length).toBe(2);
    // Hunk 0 covers "beta", hunk 1 covers "xi".
    await svc.reverseCommitChanges(hash, 'f.txt', { hunkIndex: 0 });

    const result = read(repo, 'f.txt');
    expect(result).toContain('\nbeta\n'); // hunk 0 reversed
    expect(result).toContain('\nxi2\n'); // hunk 1 untouched
  });

  it('reverses a whole hunk containing multiple change regions (reverses all of them)', async () => {
    // h.txt has two change regions (l2→l2X and l5→l5X) bundled into one hunk.
    const diff = (await svc.showCommitDiff(hash, 'h.txt'))[0];
    expect(diff.hunks.length).toBe(1);
    await svc.reverseCommitChanges(hash, 'h.txt', { hunkIndex: 0 });

    // Reversing the hunk restores BOTH regions, not just one.
    expect(read(repo, 'h.txt')).toBe(BASE_H);
  });

  it('reverses a single added line, leaving its sibling addition intact', async () => {
    const hunk = (await svc.showCommitDiff(hash, 'g.txt'))[0].hunks[0];
    const idxB = hunk.lines.findIndex((l) => l.type === 'add' && l.content === 'INSERTED-B');
    expect(idxB).toBeGreaterThanOrEqual(0);

    await svc.reverseCommitChanges(hash, 'g.txt', { hunkIndex: 0, lineIndices: [idxB] });

    const result = read(repo, 'g.txt');
    expect(result).toContain('INSERTED-A');
    expect(result).not.toContain('INSERTED-B');
  });

  it('reverses a 2-line selection, leaving the rest of the hunk intact', async () => {
    const hunk = (await svc.showCommitDiff(hash, 'g.txt'))[0].hunks[0];
    const idxA = hunk.lines.findIndex((l) => l.type === 'add' && l.content === 'INSERTED-A');
    const idxB = hunk.lines.findIndex((l) => l.type === 'add' && l.content === 'INSERTED-B');
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThanOrEqual(0);

    // Both inserted lines selected → reversing them restores the original file.
    await svc.reverseCommitChanges(hash, 'g.txt', { hunkIndex: 0, lineIndices: [idxA, idxB] });
    expect(read(repo, 'g.txt')).toBe(BASE_G);
  });

  it('reverses a selected region of a multi-region hunk, leaving the other region intact', async () => {
    // h.txt's single hunk has two regions (l2→l2X and l5→l5X). Select only the
    // first region's modify pair (the delete + its following add).
    const hunk = (await svc.showCommitDiff(hash, 'h.txt'))[0].hunks[0];
    const delIdx = hunk.lines.findIndex((l) => l.type === 'delete');
    expect(hunk.lines[delIdx + 1].type).toBe('add');

    await svc.reverseCommitChanges(hash, 'h.txt', { hunkIndex: 0, lineIndices: [delIdx, delIdx + 1] });

    const result = read(repo, 'h.txt');
    expect(result).toContain('\nl2\n');  // first region reversed
    expect(result).not.toContain('l2X');
    expect(result).toContain('\nl5X\n'); // second region untouched
  });

  it('reverses the addition of a file created by the commit (deletes it)', async () => {
    const added = commit(repo.path, 'add new', { 'new.txt': 'fresh\n' });
    expect(existsSync(join(repo.path, 'new.txt'))).toBe(true);
    await svc.reverseCommitChanges(added, 'new.txt');
    // Reversing a file-creation diff removes the file from the working tree.
    expect(existsSync(join(repo.path, 'new.txt'))).toBe(false);
  });

  it('reverses the whole hunk of a newly-created file, deleting it', async () => {
    // Reversing every line of a wholly-added file's hunk is equivalent to
    // reversing the file: the `new file mode` header reverse-applies to a delete.
    const added = commit(repo.path, 'add multi', { 'created.txt': 'a\nb\nc\n' });
    await svc.reverseCommitChanges(added, 'created.txt', { hunkIndex: 0 });
    expect(existsSync(join(repo.path, 'created.txt'))).toBe(false);
  });

  it('reverses one added line of a newly-created file, keeping the rest', async () => {
    const added = commit(repo.path, 'add multi', { 'created.txt': 'a\nb\nc\n' });
    const hunk = (await svc.showCommitDiff(added, 'created.txt'))[0].hunks[0];
    const idxB = hunk.lines.findIndex((l) => l.type === 'add' && l.content === 'b');
    expect(idxB).toBeGreaterThanOrEqual(0);

    await svc.reverseCommitChanges(added, 'created.txt', { hunkIndex: 0, lineIndices: [idxB] });

    // The file survives with only the unselected lines — the whole-file-add
    // header is rewritten to a modification so the partial reverse applies.
    expect(existsSync(join(repo.path, 'created.txt'))).toBe(true);
    expect(read(repo, 'created.txt')).toBe('a\nc\n');
  });

  it('reverses the whole hunk of a deleted file, restoring it', async () => {
    commit(repo.path, 'seed', { 'gone.txt': 'p\nq\nr\n' });
    runGit(repo.path, ['rm', 'gone.txt']);
    const del = commit(repo.path, 'remove gone');
    expect(existsSync(join(repo.path, 'gone.txt'))).toBe(false);

    await svc.reverseCommitChanges(del, 'gone.txt', { hunkIndex: 0 });
    expect(read(repo, 'gone.txt')).toBe('p\nq\nr\n');
  });

  it('reverses one deleted line of a deleted file, recreating it with just that line', async () => {
    commit(repo.path, 'seed', { 'gone.txt': 'p\nq\nr\n' });
    runGit(repo.path, ['rm', 'gone.txt']);
    const del = commit(repo.path, 'remove gone');

    const hunk = (await svc.showCommitDiff(del, 'gone.txt'))[0].hunks[0];
    const idxQ = hunk.lines.findIndex((l) => l.type === 'delete' && l.content === 'q');
    expect(idxQ).toBeGreaterThanOrEqual(0);

    // Restoring only `q`'s deletion recreates the file holding just that line;
    // the `deleted file mode` header still reverse-applies to a create.
    await svc.reverseCommitChanges(del, 'gone.txt', { hunkIndex: 0, lineIndices: [idxQ] });
    expect(read(repo, 'gone.txt')).toBe('q\n');
  });

  it('throws when the file was not changed by the commit', async () => {
    await expect(svc.reverseCommitChanges(hash, 'does-not-exist.txt')).rejects.toThrow();
  });

  it('reverses a change introduced by the root commit (diffs against the empty tree)', async () => {
    // The root commit has no parent, so its diff is taken against the empty tree
    // via `git show`. Use a fresh repo whose root commit is still HEAD so the
    // reverse applies cleanly; reversing the root's addition removes the file.
    const rootRepo = createTempRepo();
    try {
      const rootSvc = new GitService(rootRepo.path);
      const root = commit(rootRepo.path, 'root', { 'r.txt': 'one\ntwo\n' });
      expect(existsSync(join(rootRepo.path, 'r.txt'))).toBe(true);

      await rootSvc.reverseCommitChanges(root, 'r.txt');
      expect(existsSync(join(rootRepo.path, 'r.txt'))).toBe(false);
    } finally {
      rootRepo.cleanup();
    }
  });
});

// A merge commit has 2+ parents, so the diff is taken against the first parent
// whose change for the file is non-empty (mirroring showCommitDiff).
describe('GitService integration — reverseCommitChanges on a merge commit', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  // Builds: main(base → main work) and feature(base → feature work), then an
  // "evil merge" that ALSO edits m.txt while merging. The merge commit's diff
  // for m.txt against its first parent (main work) is therefore non-empty.
  function buildEvilMerge(): string {
    commit(repo.path, 'base', { 'm.txt': 'x\n', 'side.txt': 's\n' });
    runGit(repo.path, ['checkout', '-b', 'feature']);
    commit(repo.path, 'feature work', { 'feature.txt': 'f\n' });
    runGit(repo.path, ['checkout', 'main']);
    commit(repo.path, 'main work', { 'main.txt': 'mm\n' });
    runGit(repo.path, ['merge', '--no-ff', '--no-commit', 'feature']);
    writeFile(repo.path, 'm.txt', 'x\ny\n'); // change folded into the merge itself
    runGit(repo.path, ['add', '-A']);
    runGit(repo.path, ['commit', '--no-edit']);
    return head(repo.path);
  }

  it('reverses a change made by the merge commit itself', async () => {
    const mergeHash = buildEvilMerge();
    expect(runGit(repo.path, ['rev-list', '--parents', '-n1', mergeHash]).trim().split(' ').length).toBe(3);

    await svc.reverseCommitChanges(mergeHash, 'm.txt');
    // The merge added the `y` line; reversing restores the first parent's content.
    expect(read(repo, 'm.txt')).toBe('x\n');
  });

  it('throws for a file the merge left identical to both parents', async () => {
    const mergeHash = buildEvilMerge();
    // side.txt is unchanged everywhere, so the first-parent diff is empty.
    await expect(svc.reverseCommitChanges(mergeHash, 'side.txt')).rejects.toThrow(/No changes to reverse/);
  });

  // Regression (#98): main.txt is the first parent's own work, which differs
  // from the second parent (feature) but was not introduced by the merge.
  // Picking "whichever parent has hunks" used to display main.txt as added by
  // the merge and reversing it deleted main's work from the working tree.
  it('does not reverse target-branch work the merge did not introduce', async () => {
    const mergeHash = buildEvilMerge();

    expect(await svc.showCommitDiff(mergeHash, 'main.txt')).toEqual([]);
    await expect(svc.reverseCommitChanges(mergeHash, 'main.txt')).rejects.toThrow(/No changes to reverse/);
    expect(read(repo, 'main.txt')).toBe('mm\n');
  });

  it('reverses a file brought in from the merged branch', async () => {
    const mergeHash = buildEvilMerge();

    await svc.reverseCommitChanges(mergeHash, 'feature.txt');
    expect(existsSync(join(repo.path, 'feature.txt'))).toBe(false);
  });
});

// Files WITHOUT a trailing newline exercise the "\ No newline at end of file"
// marker handling in the patch builder. These read raw bytes so the assertions
// distinguish a present vs. absent trailing newline.
describe('GitService integration — reverseCommitChanges with no-trailing-newline files', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  function readBytes(file: string): string {
    return readFileSync(join(repo.path, file), 'utf-8');
  }

  // Helper: commit `before` then `after` (both written verbatim, no normalization),
  // returning the SHA of the second commit.
  function commitPair(file: string, before: string, after: string): string {
    commit(repo.path, 'base', { [file]: before });
    return commit(repo.path, 'change', { [file]: after });
  }

  it('Scenario A: reverses only the last added line, restoring "a\\nP" with no trailing newline', async () => {
    // old `a` (no EOF nl) → new `a\nP\nQ` (no EOF nl). Reverse only `Q`.
    const hash = commitPair('f', 'a', 'a\nP\nQ');
    const hunk = (await svc.showCommitDiff(hash, 'f'))[0].hunks[0];
    const idxQ = hunk.lines.findIndex((l) => l.type === 'add' && l.content === 'Q');
    expect(idxQ).toBeGreaterThanOrEqual(0);

    await svc.reverseCommitChanges(hash, 'f', { hunkIndex: 0, lineIndices: [idxQ] });

    // Must be exactly "a\nP" — NOT "a\nP\n" (the old bug gained a trailing newline).
    expect(readBytes('f')).toBe('a\nP');
  });

  it('Scenario B: reverses only the deleted line, restoring it on its own line without fusing', async () => {
    // old `X\nold` (no EOF nl) → new `X\nnew1\nnew2` (no EOF nl). Reverse only `old`.
    const hash = commitPair('f', 'X\nold', 'X\nnew1\nnew2');
    const hunk = (await svc.showCommitDiff(hash, 'f'))[0].hunks[0];
    const idxOld = hunk.lines.findIndex((l) => l.type === 'delete' && l.content === 'old');
    expect(idxOld).toBeGreaterThanOrEqual(0);

    await svc.reverseCommitChanges(hash, 'f', { hunkIndex: 0, lineIndices: [idxOld] });

    // Must be "X\nold\nnew1\nnew2" — NOT "X\noldnew1\nnew2" (old bug fused old+new1).
    expect(readBytes('f')).toBe('X\nold\nnew1\nnew2');
  });

  it('reverses a whole no-newline hunk back to the pre-commit bytes', async () => {
    const hash = commitPair('f', 'a\ntail', 'A\ntail');
    await svc.reverseCommitChanges(hash, 'f');
    // Trailing newline absence is preserved through the round-trip.
    expect(readBytes('f')).toBe('a\ntail');
  });

  it('regression: a normal newline-terminated single-line reverse still works', async () => {
    // The common path — files DO end in a newline — must remain correct.
    const hash = commitPair('f', 'a\nb\n', 'a\nb\nc\n');
    const hunk = (await svc.showCommitDiff(hash, 'f'))[0].hunks[0];
    const idxC = hunk.lines.findIndex((l) => l.type === 'add' && l.content === 'c');
    expect(idxC).toBeGreaterThanOrEqual(0);

    await svc.reverseCommitChanges(hash, 'f', { hunkIndex: 0, lineIndices: [idxC] });

    expect(readBytes('f')).toBe('a\nb\n');
  });
});

describe('GitService integration — a renamed file', () => {
  let repo: TempRepo;
  let svc: GitService;
  let hash: string;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'base', { 'old.txt': BASE_F });
    runGit(repo.path, ['mv', 'old.txt', 'new.txt']);
    // A rename that also edits two lines far apart: two hunks.
    hash = commit(repo.path, 'rename', { 'new.txt': CHANGED_F });
  });
  afterEach(() => repo.cleanup());

  it('shows the rename with only its edits when given the old path', async () => {
    const diff = (await svc.showCommitDiff(hash, 'new.txt', 'old.txt'))[0];
    expect(diff.file).toBe('new.txt');
    expect(diff.oldFile).toBe('old.txt');
    expect(diff.hunks.length).toBe(2);
  });

  it('undoes the whole change: the file moves back with its old content', async () => {
    await svc.reverseCommitChanges(hash, 'new.txt', undefined, 'old.txt');
    expect(existsSync(join(repo.path, 'new.txt'))).toBe(false);
    expect(read(repo, 'old.txt')).toBe(BASE_F);
  });

  it('undoes one hunk in place, keeping the new name and the other hunk', async () => {
    await svc.reverseCommitChanges(hash, 'new.txt', { hunkIndex: 0 }, 'old.txt');
    expect(existsSync(join(repo.path, 'old.txt'))).toBe(false);
    const result = read(repo, 'new.txt');
    expect(result).toContain('\nbeta\n');
    expect(result).toContain('\nxi2\n');
  });
});

describe('GitService integration — a copied file (diff.renames=copies)', () => {
  let repo: TempRepo;
  let svc: GitService;
  let hash: string;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'base', { 'a.txt': BASE_F });
    runGit(repo.path, ['config', 'diff.renames', 'copies']);
    // git finds a copy only when the source changed in the same commit.
    hash = commit(repo.path, 'copy', { 'a.txt': BASE_F.replace('gamma', 'gamma2'), '사본.txt': CHANGED_F });
  });
  afterEach(() => repo.cleanup());

  it('undoes the whole change by removing the copy, leaving its source alone', async () => {
    await svc.reverseCommitChanges(hash, '사본.txt', undefined, 'a.txt');
    expect(existsSync(join(repo.path, '사본.txt'))).toBe(false);
    expect(read(repo, 'a.txt')).toContain('gamma2');
  });

  it('undoes one hunk of the copy, by the hunks shown for it', async () => {
    await svc.reverseCommitChanges(hash, '사본.txt', { hunkIndex: 1 }, 'a.txt');
    expect(read(repo, '사본.txt')).toBe(CHANGED_F.replace('xi2', 'xi'));
    expect(read(repo, 'a.txt')).toContain('gamma2');
  });
});

describe('GitService integration — paths with glob characters', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  it('reverses only the file named `[ab].txt`, not `a.txt` that the glob would match', async () => {
    commit(repo.path, 'base', { 'a.txt': 'a\n', '[ab].txt': 'x\n' });
    const hash = commit(repo.path, 'change', { 'a.txt': 'a2\n', '[ab].txt': 'x2\n' });

    await svc.reverseCommitChanges(hash, '[ab].txt');

    expect(read(repo, '[ab].txt')).toBe('x\n');
    expect(read(repo, 'a.txt')).toBe('a2\n');
  });
});
