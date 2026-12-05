import { describe, it, expect } from 'vitest';
import { toFlatFileList, ancestorDirs } from '../fileList';

describe('toFlatFileList', () => {
  it('splits each path into file name and parent dir', () => {
    expect(toFlatFileList([{ path: 'src/lib/a.ts', status: 'M' }])).toEqual([
      { path: 'src/lib/a.ts', name: 'a.ts', dir: 'src/lib', status: 'M' },
    ]);
  });

  it('uses an empty dir for root-level files', () => {
    expect(toFlatFileList([{ path: 'README.md', status: 'A' }])).toEqual([
      { path: 'README.md', name: 'README.md', dir: '', status: 'A' },
    ]);
  });

  it('sorts by full path', () => {
    const out = toFlatFileList([
      { path: 'src/b.ts', status: 'M' },
      { path: 'README.md', status: 'M' },
      { path: 'src/a/z.ts', status: 'A' },
      { path: 'src/a.ts', status: 'D' },
    ]);
    expect(out.map(f => f.path)).toEqual(['README.md', 'src/a.ts', 'src/a/z.ts', 'src/b.ts']);
  });

  it('does not mutate the input array', () => {
    const input = [{ path: 'b', status: 'M' }, { path: 'a', status: 'M' }];
    toFlatFileList(input);
    expect(input.map(f => f.path)).toEqual(['b', 'a']);
  });

  it('sorts by file name, then path, with sortKey "name"', () => {
    const out = toFlatFileList([
      { path: 'src/z/index.ts', status: 'M' },
      { path: 'b.ts', status: 'M' },
      { path: 'lib/index.ts', status: 'A' },
      { path: 'src/a.ts', status: 'M' },
    ], 'name');
    expect(out.map(f => f.path)).toEqual(['src/a.ts', 'b.ts', 'lib/index.ts', 'src/z/index.ts']);
  });

  it('groups by status (A, M, R, C, D, N), then path, with sortKey "status"', () => {
    const out = toFlatFileList([
      { path: 'd.ts', status: 'D' },
      { path: 'z.ts', status: 'M' },
      { path: 'r.ts', status: 'R' },
      { path: 'n', status: 'N' },
      { path: 'b.ts', status: 'A' },
      { path: 'a.ts', status: 'M' },
      { path: 'c.ts', status: 'C' },
      { path: 'u.ts', status: 'U' },
    ], 'status');
    expect(out.map(f => f.path)).toEqual(['b.ts', 'a.ts', 'z.ts', 'r.ts', 'c.ts', 'd.ts', 'n', 'u.ts']);
  });

  it('defaults to path order', () => {
    const files = [{ path: 'src/b.ts' }, { path: 'a/z.ts' }];
    expect(toFlatFileList(files)).toEqual(toFlatFileList(files, 'path'));
  });
});

describe('ancestorDirs', () => {
  it('lists the folder path for each tree level above the row', () => {
    expect(ancestorDirs('src/lib/a.ts')).toEqual(['src', 'src/lib']);
    expect(ancestorDirs('src/lib')).toEqual(['src']);
    expect(ancestorDirs('README.md')).toEqual([]);
  });
});

