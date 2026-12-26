import type { ChangedFile } from '../types';
import { uiPrefs } from '../stores/uiPrefs.svelte';
import { toFlatFileList } from './fileList';
import { allFolderPaths, buildFileTree, collectFilePaths, type FileTreeNode } from './fileTree';

/** The changed files as the list shows them, and which folders are open. */
export class FileTreeState {
  expanded = $state.raw<ReadonlySet<string>>(new Set());
  readonly tree = $derived.by(() => buildFileTree(this.files()));
  // Flat list view (issue #60). Derived alongside the tree so toggling is instant.
  readonly isList = $derived(uiPrefs.fileViewMode === 'list');
  readonly list = $derived.by(() => toFlatFileList(this.files(), uiPrefs.fileSortKey));
  // Each folder row's changed files, gathered once per tree rather than per
  // row on every render.
  private readonly filesUnder = $derived.by(() => {
    const out = new Map<string, string[]>();
    const visit = (nodes: readonly FileTreeNode[]) => {
      for (const node of nodes) {
        if (node.isFile) continue;
        out.set(node.path, collectFilePaths(node));
        visit(node.children);
      }
    };
    visit(this.tree);
    return out;
  });

  constructor(private readonly files: () => readonly ChangedFile[]) {}

  /** The files listed, from top to bottom; not those in a closed folder. */
  shownFiles(): string[] {
    if (this.isList) return this.list.map(f => f.path);
    const visit = (nodes: readonly FileTreeNode[]): string[] =>
      nodes.flatMap(node => (node.isFile ? [node.path] : this.expanded.has(node.path) ? visit(node.children) : []));
    return visit(this.tree);
  }

  toggle(dirPath: string): void {
    const next = new Set(this.expanded);
    if (!next.delete(dirPath)) next.add(dirPath);
    this.expanded = next;
  }

  expandAll(): void {
    this.expanded = allFolderPaths(this.files());
  }

  // A collapsed folder counts as selected when every changed file under it is
  // selected. An expanded folder is never highlighted: its files are visible and
  // already highlighted individually, so highlighting the folder too is redundant
  // (and looked wrong for a folder holding a single, plainly-selected file).
  isFolderSelected(node: FileTreeNode, selected: ReadonlySet<string>): boolean {
    if (selected.size === 0 || this.expanded.has(node.path)) return false;
    const filesUnder = this.filesUnder.get(node.path) ?? [];
    return filesUnder.length > 0 && filesUnder.every(p => selected.has(p));
  }
}
