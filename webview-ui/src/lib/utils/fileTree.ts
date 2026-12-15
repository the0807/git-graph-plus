// Tree (folder) representation of changed files for the commit details
// panel's tree view; fileList.ts is the flat list view.

export interface FileTreeNode {
  name: string;
  /** Repo-relative path; for a compacted chain, the deepest folder's path. */
  path: string;
  children: FileTreeNode[];
  isFile: boolean;
  status?: string;
}

/**
 * Builds the changed-file tree: folders before files, each sorted by name,
 * with single-child folder chains compacted into one `a/b/c` node.
 */
export function buildFileTree(commitFiles: ReadonlyArray<{ path: string; status?: string }>): FileTreeNode[] {
  const root: FileTreeNode = { name: '', path: '', children: [], isFile: false };

  for (const { path: filePath, status } of commitFiles) {
    const parts = filePath.split('/');
    let node = root;
    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      let child = node.children.find(c => c.name === parts[i] && c.isFile === isLast);
      if (!child) {
        child = {
          name: parts[i],
          path: isLast ? filePath : parts.slice(0, i + 1).join('/'),
          children: [],
          isFile: isLast,
          status: isLast ? status : undefined,
        };
        node.children.push(child);
      }
      node = child;
    }
  }

  function sortTree(nodes: FileTreeNode[]): FileTreeNode[] {
    nodes.sort((a, b) => {
      if (a.isFile !== b.isFile) return a.isFile ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (!n.isFile) sortTree(n.children);
    }
    return nodes;
  }

  function compactDirectoryChains(nodes: FileTreeNode[]): FileTreeNode[] {
    return nodes.map((node) => {
      if (node.isFile) return node;

      const names = [node.name];
      let current = node;
      while (true) {
        const onlyChild = current.children.length === 1 ? current.children[0] : undefined;
        if (!onlyChild || onlyChild.isFile) break;
        current = onlyChild;
        names.push(current.name);
      }

      return {
        ...current,
        name: names.join('/'),
        children: compactDirectoryChains(current.children),
      };
    });
  }

  return compactDirectoryChains(sortTree(root.children));
}

/** All changed-file paths under a tree node (the node itself if it's a file). */
export function collectFilePaths(node: FileTreeNode): string[] {
  return node.isFile ? [node.path] : node.children.flatMap(collectFilePaths);
}
