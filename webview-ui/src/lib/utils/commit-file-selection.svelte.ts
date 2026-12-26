import { selectFileRange, toggleFileSelection } from '../file-selection';
import { collectFilePaths, type FileTreeNode } from './fileTree';

// A click on the already-open file collapses its inline diff, but the first
// click of a double-click must not: the double-click opens the editor diff and
// should leave the inline diff open. So collapsing waits out the double-click
// window, and a double-click cancels it (no close-then-reopen flicker).
const COLLAPSE_DELAY_MS = 250;

interface SelectionOptions {
  /** Whether Ctrl/Cmd- and Shift-click pick several files (for a patch). */
  multiple: () => boolean;
  /** The files listed, from top to bottom. */
  order: () => readonly string[];
  /** Whether a click opens the file's diff in the editor instead of inline. */
  opensInEditor: () => boolean;
  open: (path: string) => void;
}

/** The files selected in the details panel's list. */
export class CommitFileSelection {
  /** The file whose diff is open. */
  current = $state<string | null>(null);
  /** Every selected file; more than one for "Create Patch from selected". */
  paths = $state.raw<ReadonlySet<string>>(new Set());
  /** Where a Shift-click's range starts. */
  private anchor: string | null = null;
  private pendingCollapse: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: SelectionOptions) {}

  /** Select just this file, or with null none. */
  select(path: string | null): void {
    this.current = path;
    this.anchor = path;
    this.paths = new Set(path === null ? [] : [path]);
  }

  clickFile(e: MouseEvent, path: string): void {
    // The second click of a double-click: ondblclick handles it.
    if (e.detail > 1) return;
    if (e.shiftKey && this.options.multiple()) {
      this.cancelCollapse();
      const range = selectFileRange(this.options.order(), this.anchor, path);
      this.anchor ??= path;
      this.paths = e.ctrlKey || e.metaKey ? new Set([...this.paths, ...range]) : range;
      this.current = path;
      return;
    }
    if ((e.ctrlKey || e.metaKey) && this.options.multiple()) {
      this.anchor = path;
      const next = toggleFileSelection({ selected: this.paths, current: this.current }, path);
      this.paths = next.selected;
      this.current = next.current;
      return;
    }
    if (this.options.opensInEditor()) {
      // Select the file and open its diff in the editor. A keyboard step
      // (.click() from the arrow keys, detail 0) only selects, so arrowing
      // through the list doesn't move focus to the editor at each row.
      this.cancelCollapse();
      this.select(path);
      if (e.detail === 1) this.options.open(path);
      return;
    }
    // Plain click: select just this file (toggle off if it's the sole selection).
    if (this.current === path && this.paths.size <= 1) {
      this.deferCollapse(() => {
        if (this.current === path && this.paths.size <= 1) {
          this.select(null);
        }
      });
    } else {
      this.cancelCollapse();
      this.select(path);
    }
  }

  /** Ctrl/Cmd-click a folder: add or remove every changed file under it. */
  toggleFolder(node: FileTreeNode): void {
    const filesUnder = collectFilePaths(node);
    const next = new Set(this.paths);
    const allSelected = filesUnder.length > 0 && filesUnder.every(p => next.has(p));
    if (allSelected) {
      for (const p of filesUnder) next.delete(p);
      if (this.current && filesUnder.includes(this.current)) {
        this.current = next.size > 0 ? [...next][next.size - 1] : null;
      }
    } else {
      for (const p of filesUnder) next.add(p);
      if (filesUnder.length > 0) this.current = filesUnder[filesUnder.length - 1];
    }
    this.paths = next;
  }

  private deferCollapse(collapse: () => void): void {
    this.cancelCollapse();
    this.pendingCollapse = setTimeout(() => {
      this.pendingCollapse = null;
      collapse();
    }, COLLAPSE_DELAY_MS);
  }

  cancelCollapse(): void {
    if (this.pendingCollapse) clearTimeout(this.pendingCollapse);
    this.pendingCollapse = null;
  }
}
