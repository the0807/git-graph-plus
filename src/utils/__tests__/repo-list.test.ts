import { describe, it, expect } from 'vitest';
import { repoEntry, withRepo } from '../repo-list';
import type { RepoInfo } from '../../git/types';

const repos: RepoInfo[] = [{ path: '/w/app', name: 'app', type: 'root' }];

describe('repoEntry', () => {
  it('is the discovered entry, or one named after the folder', () => {
    expect(repoEntry(repos, '/w/app/')).toBe(repos[0]);
    expect(repoEntry(repos, 'C:\\w\\deep\\lib')).toEqual({ path: 'C:\\w\\deep\\lib', name: 'lib', type: 'root' });
  });
});

describe('withRepo', () => {
  it('adds a missing repository once, at the end', () => {
    expect(withRepo(repos, '/w/app')).toEqual(repos);
    expect(withRepo(repos, '/w/lib').map(r => r.name)).toEqual(['app', 'lib']);
  });
});
