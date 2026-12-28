import { compareBranches } from '../git/branch-order';

interface FolderNode<T> {
  leaves: Array<{ value: T; name: string }>;
  subfolders: Map<string, FolderNode<T>>;
}

/**
 * Groups `values` into folders by the `/` in their path, as the Branches and
 * Remotes views show branches: `feature/a` sits in a `feature` folder. In
 * each folder the leaves come first (`compareBranches`), then the
 * subfolders, sorted case-insensitively. `makeFolder` returns a folder
 * whose `children` the caller fills in, so a leaf can know its parent.
 */
export function buildFolderTree<T, Leaf, Folder extends { children: Array<Leaf | Folder> }>(
  values: readonly T[],
  pathOf: (value: T) => string,
  makeLeaf: (value: T, name: string, parent: Folder | undefined) => Leaf,
  makeFolder: (name: string, parent: Folder | undefined) => Folder,
  isDefault: (value: T) => boolean = () => false,
): Array<Leaf | Folder> {
  const root: FolderNode<T> = { leaves: [], subfolders: new Map() };
  for (const value of values) {
    const parts = pathOf(value).split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let next = node.subfolders.get(part);
      if (!next) node.subfolders.set(part, next = { leaves: [], subfolders: new Map() });
      node = next;
    }
    node.leaves.push({ value, name: parts[parts.length - 1] });
  }

  const render = (node: FolderNode<T>, parent: Folder | undefined): Array<Leaf | Folder> => {
    const leaves = [...node.leaves].sort((a, b) => compareBranches(
      { name: a.name, isDefault: isDefault(a.value) }, { name: b.name, isDefault: isDefault(b.value) }));
    const folders = [...node.subfolders].sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()));
    return [
      ...leaves.map(l => makeLeaf(l.value, l.name, parent)),
      ...folders.map(([name, sub]) => {
        const folder = makeFolder(name, parent);
        folder.children = render(sub, folder);
        return folder;
      }),
    ];
  };
  return render(root, undefined);
}
