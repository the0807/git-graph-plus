import { describe, it, expect } from 'vitest';
import { buildFolderTree } from '../folder-tree';

interface Folder { name: string; parent?: Folder; children: Array<string | Folder> }

const tree = (paths: string[], defaultBranch?: string) => buildFolderTree<string, string, Folder>(
  paths,
  p => p,
  (_p, name, parent) => (parent ? `${parent.name}:${name}` : name),
  (name, parent) => ({ name, parent, children: [] }),
  p => p === defaultBranch,
);

describe('buildFolderTree', () => {
  it('puts leaves first, primary branch names on top, then folders, case-insensitively', () => {
    const items = tree(['zeta', 'Alpha', 'develop', 'main', 'feature/b', 'Bugfix/x']);
    expect(items.slice(0, 4)).toEqual(['main', 'develop', 'Alpha', 'zeta']);
    expect((items.slice(4) as Folder[]).map(f => f.name)).toEqual(['Bugfix', 'feature']);
  });

  it('puts the default branch before main', () => {
    expect(tree(['alpha', 'main', 'production'], 'production')).toEqual(['production', 'main', 'alpha']);
  });

  it('nests folders and hands each leaf its parent folder', () => {
    const [folder] = tree(['a/b/c', 'a/d']) as Folder[];
    expect(folder.name).toBe('a');
    expect(folder.children[0]).toBe('a:d');
    const inner = folder.children[1] as Folder;
    expect(inner.parent).toBe(folder);
    expect(inner.children).toEqual(['b:c']);
  });
});
