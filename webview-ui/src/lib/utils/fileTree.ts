// Tree (folder) representation of changed files for the commit details
// panel's tree view; fileList.ts is the flat list view.

import type { FileStatus } from '../../../../src/git/file-status';

export interface FileTreeNode {
  name: string;
  /** Repo-relative path; for a compacted chain, the deepest folder's path. */
  path: string;
  children: FileTreeNode[];
  isFile: boolean;
  status?: FileStatus;
}

// Shared, as in fileList.ts: localeCompare builds a collator per call.
const collator = new Intl.Collator();

/**
 * Builds the changed-file tree: folders before files, each sorted by name,
 * with single-child folder chains compacted into one `a/b/c` node.
 */
export function buildFileTree(commitFiles: ReadonlyArray<{ path: string; status?: FileStatus }>): FileTreeNode[] {
  const root: FileTreeNode = { name: '', path: '', children: [], isFile: false };
  // Each folder's children by name and kind, so a folder of thousands of
  // files isn't scanned once per file.
  const index = new Map<FileTreeNode, Map<string, FileTreeNode>>();
  const childKey = (name: string, isFile: boolean) => `${isFile ? 'f' : 'd'}:${name}`;

  for (const { path: filePath, status } of commitFiles) {
    const parts = filePath.split('/');
    let node = root;
    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      let byName = index.get(node);
      if (!byName) { byName = new Map(); index.set(node, byName); }
      const key = childKey(parts[i], isLast);
      let child = byName.get(key);
      if (!child) {
        child = {
          name: parts[i],
          path: isLast ? filePath : parts.slice(0, i + 1).join('/'),
          children: [],
          isFile: isLast,
          status: isLast ? status : undefined,
        };
        node.children.push(child);
        byName.set(key, child);
      }
      node = child;
    }
  }

  function sortTree(nodes: FileTreeNode[]): FileTreeNode[] {
    nodes.sort((a, b) => {
      if (a.isFile !== b.isFile) return a.isFile ? 1 : -1;
      return collator.compare(a.name, b.name);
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

/** Every folder holding a changed file, at each depth (`a`, `a/b`, ...): the
 *  set that shows the whole tree expanded. */
export function allFolderPaths(files: ReadonlyArray<{ path: string }>): Set<string> {
  const out = new Set<string>();
  for (const { path } of files) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join('/'));
  }
  return out;
}

/** The keys of the folder rows above `filePath`, outermost first. A compacted
 *  chain (`a/b/c`) is one row, so one key. */
export function folderKeysAbove(tree: readonly FileTreeNode[], filePath: string): string[] {
  const keys: string[] = [];
  let nodes = tree;
  for (;;) {
    const dir = nodes.find(n => !n.isFile && filePath.startsWith(n.path + '/'));
    if (!dir) break;
    keys.push(dir.path);
    nodes = dir.children;
  }
  return keys;
}

/**
 * The folder ←/→ folds or unfolds for a file whose folder rows are `above`
 * (outermost first), like a tree view: `collapse` takes the innermost folder
 * still shown open, `expand` the outermost collapsed one. Null when there is
 * none to change.
 */
export function folderToToggle(above: readonly string[], expanded: ReadonlySet<string>, action: 'collapse' | 'expand'): string | null {
  const firstCollapsed = above.findIndex(k => !expanded.has(k));
  if (action === 'expand') return firstCollapsed >= 0 ? above[firstCollapsed] : null;
  const innermostOpen = (firstCollapsed >= 0 ? firstCollapsed : above.length) - 1;
  return innermostOpen >= 0 ? above[innermostOpen] : null;
}
