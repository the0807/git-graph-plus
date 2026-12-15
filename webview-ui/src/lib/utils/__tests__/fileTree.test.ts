import { describe, it, expect } from 'vitest';
import { buildFileTree, collectFilePaths, type FileTreeNode } from '../fileTree';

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
