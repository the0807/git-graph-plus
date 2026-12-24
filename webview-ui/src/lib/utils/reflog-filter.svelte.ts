import { reflogActionType } from '../reflog-action';
import type { ReflogEntry } from '../types';

/** What the reflog view's search bar limits the entries to, and its open menus. */
export class ReflogFilter {
  query = $state('');
  actions = $state.raw<ReadonlySet<string>>(new Set());
  danglingOnly = $state(false);
  refOpen = $state(false);
  refQuery = $state('');
  actionOpen = $state(false);

  reset(): void {
    this.query = '';
    this.actions = new Set();
    this.danglingOnly = false;
    this.refOpen = false;
    this.refQuery = '';
    this.actionOpen = false;
  }

  toggleAction(action: string): void {
    const next = new Set(this.actions);
    if (!next.delete(action)) next.add(action);
    this.actions = next;
  }

  apply(entries: readonly ReflogEntry[]): readonly ReflogEntry[] {
    const q = this.query.trim().toLowerCase();
    return entries.filter(entry => {
      if (this.danglingOnly && !entry.dangling) return false;
      if (this.actions.size > 0) {
        const actionType = reflogActionType(entry.message);
        if (!this.actions.has(actionType)) return false;
      }
      if (q) {
        const haystack = (entry.shortHash + ' ' + entry.message).toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }
}
