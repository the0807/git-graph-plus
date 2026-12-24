import { describe, it, expect } from 'vitest';
import { diffForFile, renamePaths } from '../git-diff';
import type { DiffData } from '../types';

describe('renamePaths', () => {
  it('adds the old path of a rename only', () => {
    expect(renamePaths('new.ts', 'old.ts')).toEqual(['old.ts', 'new.ts']);
    expect(renamePaths('a.ts', 'a.ts')).toEqual(['a.ts']);
    expect(renamePaths('a.ts', undefined)).toEqual(['a.ts']);
  });
});

describe('diffForFile', () => {
  const diff = (file: string, newFile?: string): DiffData => ({ file, newFile, hunks: [], isBinary: false, isImage: false });

  it('finds the diff by either side and keys it by the asked path', () => {
    expect(diffForFile([diff('x.ts'), diff('old.ts', 'new.ts')], 'new.ts')).toMatchObject({ file: 'new.ts', newFile: 'new.ts' });
    expect(diffForFile([diff('only.ts')], 'other.ts')?.file).toBe('other.ts');
    expect(diffForFile([], 'a.ts')).toBeNull();
  });
});
