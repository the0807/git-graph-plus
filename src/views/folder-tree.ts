/** Branch names listed first, before the rest, in the sidebar's trees. */
const PRIMARY_BRANCHES = ['main', 'master', 'develop', 'dev', 'trunk'];

interface FolderNode<T> {
  leaves: Array<{ value: T; name: string }>;
  subfolders: Map<string, FolderNode<T>>;
}

/**
 * Groups `values` into folders by the `/` in their path, as the Branches and
 * Remotes views show branches: `feature/a` sits in a `feature` folder. In
 * each folder the leaves come first (primary branch names on top), then the
 * subfolders, each sorted case-insensitively. `makeFolder` returns a folder
 * whose `children` the caller fills in, so a leaf can know its parent.
 */
export function buildFolderTree<T, Leaf, Folder extends { children: Array<Leaf | Folder> }>(
  values: readonly T[],
  pathOf: (value: T) => string,
  makeLeaf: (value: T, name: string, parent: Folder | undefined) => Leaf,
  makeFolder: (name: string, parent: Folder | undefined) => Folder,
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
    const leaves = [...node.leaves].sort((a, b) => compareBranchNames(a.name, b.name));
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

function compareBranchNames(a: string, b: string): number {
  const lowerA = a.toLowerCase();
  const lowerB = b.toLowerCase();
  const orderA = PRIMARY_BRANCHES.includes(lowerA) ? 0 : 1;
  const orderB = PRIMARY_BRANCHES.includes(lowerB) ? 0 : 1;
  return orderA !== orderB ? orderA - orderB : lowerA.localeCompare(lowerB);
}
