import { describe, it, expect } from 'vitest';
import { buildFileTree, collectFilePaths, type FileTreeNode, allFolderPaths, folderKeysAbove, folderToToggle } from '../fileTree';

/** The tree as `name` lines indented by depth, folders marked with a slash. */
function outline(nodes: FileTreeNode[], depth = 0): string[] {
  return nodes.flatMap(n => [
    `${'  '.repeat(depth)}${n.name}${n.isFile ? '' : '/'}`,
    ...outline(n.children, depth + 1),
  ]);
}

describe('buildFileTree', () => {
  it('puts folders before files, each sorted by name', () => {
    const tree = buildFileTree([
      { path: 'z.ts', status: 'M' },
      { path: 'src/b.ts', status: 'A' },
      { path: 'a.ts', status: 'D' },
      { path: 'lib/x.ts', status: 'M' },
      { path: 'src/a.ts', status: 'M' },
    ]);
    expect(outline(tree)).toEqual(['lib/', '  x.ts', 'src/', '  a.ts', '  b.ts', 'a.ts', 'z.ts']);
    expect(tree.find(n => n.name === 'a.ts')).toMatchObject({ path: 'a.ts', status: 'D', isFile: true });
  });

  it('compacts single-child folder chains and keeps the deepest path', () => {
    const tree = buildFileTree([{ path: 'a/b/c/file.ts', status: 'M' }, { path: 'a/b/c/other.ts', status: 'M' }]);
    expect(outline(tree)).toEqual(['a/b/c/', '  file.ts', '  other.ts']);
    expect(tree[0].path).toBe('a/b/c');
  });

  it('keeps a file and a folder of the same name apart', () => {
    const tree = buildFileTree([{ path: 'x', status: 'D' }, { path: 'x/y.ts', status: 'A' }]);
    expect(outline(tree)).toEqual(['x/', '  y.ts', 'x']);
  });
});

describe('collectFilePaths', () => {
  it('lists every file under a folder, or the file itself', () => {
    const tree = buildFileTree([{ path: 'src/a.ts' }, { path: 'src/sub/b.ts' }, { path: 'top.ts' }]);
    expect(collectFilePaths(tree[0]).sort()).toEqual(['src/a.ts', 'src/sub/b.ts']);
    expect(collectFilePaths(tree[1])).toEqual(['top.ts']);
  });
});

describe('allFolderPaths', () => {
  it('lists every folder at each depth, and none for a top-level file', () => {
    expect([...allFolderPaths([{ path: 'a/b/c.ts' }, { path: 'a/d.ts' }, { path: 'e.ts' }])].sort()).toEqual(['a', 'a/b']);
  });
});

describe('folderKeysAbove', () => {
  const tree = buildFileTree([{ path: 'src/lib/x/a.ts' }, { path: 'src/lib/x/b.ts' }, { path: 'src/main.ts' }, { path: 'top.ts' }]);

  it('gives the folder rows above a file, outermost first', () => {
    expect(folderKeysAbove(tree, 'src/lib/x/a.ts')).toEqual(['src', 'src/lib/x']);
  });

  it('gives none for a top-level file', () => {
    expect(folderKeysAbove(tree, 'top.ts')).toEqual([]);
  });
});

describe('folderToToggle', () => {
  const above = ['src', 'src/lib', 'src/lib/x'];

  it('collapses the innermost folder still open', () => {
    expect(folderToToggle(above, new Set(above), 'collapse')).toBe('src/lib/x');
    expect(folderToToggle(above, new Set(['src']), 'collapse')).toBe('src');
  });

  it('expands the outermost collapsed folder', () => {
    expect(folderToToggle(above, new Set(['src']), 'expand')).toBe('src/lib');
  });

  it('has nothing to change at either end', () => {
    expect(folderToToggle(above, new Set(above), 'expand')).toBeNull();
    expect(folderToToggle(above, new Set(), 'collapse')).toBeNull();
    expect(folderToToggle([], new Set(), 'expand')).toBeNull();
  });
});
