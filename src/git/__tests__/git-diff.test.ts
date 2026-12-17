import { describe, it, expect } from 'vitest';
import { diffForFile, parseNameStatus, renamePaths } from '../git-diff';
import type { DiffData } from '../types';

describe('parseNameStatus', () => {
  it('returns the new path for renames and copies, exposing oldPath', () => {
    // With -z git emits `R<score>\0<old>\0<new>\0` / `C<score>\0<old>\0<new>\0`
    // for renames and copies, and `<status>\0<path>\0` for everything else.
    const raw = 'M\0src/foo.ts\0R100\0old.ts\0new.ts\0C50\0lib/a.ts\0lib/b.ts\0D\0gone.ts\0';
    const result = parseNameStatus(raw);
    expect(result).toEqual([
      { path: 'src/foo.ts', status: 'M' },
      { path: 'new.ts', status: 'R', oldPath: 'old.ts' },
      { path: 'lib/b.ts', status: 'C', oldPath: 'lib/a.ts' },
      { path: 'gone.ts', status: 'D' },
    ]);
  });

  it('keeps paths with quotes, backslashes and tabs as they are', () => {
    expect(parseNameStatus('M\0say "hi".txt\0A\0a\\b\tc.txt\0')).toEqual([
      { path: 'say "hi".txt', status: 'M' },
      { path: 'a\\b\tc.txt', status: 'A' },
    ]);
  });
});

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
