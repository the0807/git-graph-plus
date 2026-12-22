import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commit, initRepo } from '../../../src/git/__tests__/integration/helpers';
import { samePath } from '../../../src/utils/path';
import { findRepo, mayOpen } from '../workspace-repo';

let root: string;
beforeEach(() => { root = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-workspace-'))); });
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

function repoAt(...path: string[]): string {
  const repo = join(root, ...path);
  initRepo(repo);
  return repo;
}

describe('findRepo', () => {
  it('is the folder itself, the repository around it, or the first one in it', async () => {
    const repo = repoAt('all', 'b');
    repoAt('all', 'c');
    const sub = join(repo, 'packages', '한글');
    mkdirSync(sub, { recursive: true });
    expect(await findRepo(repo)).toBe(repo);
    expect(samePath((await findRepo(sub))!, repo)).toBe(true);
    expect(samePath((await findRepo(join(root, 'all')))!, repo)).toBe(true);
  });

  it('finds a repository made after there was none', async () => {
    expect(await findRepo(root)).toBeNull();
    const repo = repoAt('later');
    expect(samePath((await findRepo(root))!, repo)).toBe(true);
  });

  it('leaves out a repository that was renamed or deleted since', async () => {
    const first = repoAt('a');
    const second = repoAt('b');
    expect(samePath((await findRepo(root))!, first)).toBe(true);
    const renamed = join(root, 'c');
    renameSync(first, renamed);
    expect(samePath((await findRepo(root))!, second)).toBe(true);
    rmSync(second, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    expect(samePath((await findRepo(root))!, renamed)).toBe(true);
  });
});

describe('mayOpen', () => {
  it('allows a repository made after it was refused', async () => {
    const folder = join(root, 'all');
    repoAt('all', 'a');
    expect(await mayOpen(folder, join(folder, 'b'))).toBe(false);
    const later = repoAt('all', 'b');
    expect(await mayOpen(folder, later)).toBe(true);
  });

  it('allows the repositories the folder leads to, and no other', async () => {
    const repo = repoAt('all', 'a');
    commit(repo, 'one');
    const other = repoAt('other');
    const sub = join(repo, 'packages');
    mkdirSync(sub);
    expect(await mayOpen(repo, repo)).toBe(true);
    expect(await mayOpen(sub, repo)).toBe(true);
    expect(await mayOpen(join(root, 'all'), repo)).toBe(true);
    expect(await mayOpen(repo, other)).toBe(false);
    expect(await mayOpen(join(root, 'all'), other)).toBe(false);
    expect(await mayOpen(join(root, 'all'), join(root, 'all', '..', 'other'))).toBe(false);
  });

  // Windows lets only administrators make links.
  it.skipIf(process.platform === 'win32')('does not follow a link out of the folder', async () => {
    const folder = join(root, 'all');
    const other = repoAt('other');
    repoAt('all', 'a');
    symlinkSync(other, join(folder, 'link'));
    expect(await mayOpen(folder, join(folder, 'link'))).toBe(false);
    expect(await mayOpen(folder, other)).toBe(false);
  });
});
