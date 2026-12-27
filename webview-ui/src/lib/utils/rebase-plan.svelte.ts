import { untrack } from 'svelte';
import { foldsIn } from '../../../../src/git/squash-groups';
import { applyAutosquash, hasAutosquashTargets } from '../autosquash';
import { REBASE_ACTION_KEYS } from '../rebase-actions';
import { canFold, moveTodo, setTodoAction, squashRoles, syncSquashMessages, type TodoEntry } from '../rebase-todos';

/** The todo list of an interactive rebase as the user edits it.
 *  Create it while a component initializes: it runs an effect of its own. */
export class RebasePlan {
  todos = $state<TodoEntry[]>([]);
  /** Row targeted by keyboard shortcuts. */
  selectedIndex = $state(0);
  dragIndex = $state<number | null>(null);
  autosquash = $state(false);
  /** The freshly-loaded list (all `pick`, source order), never rendered or
   *  mutated. Kept so the autosquash toggle can restore it without re-fetching. */
  private original = $state.raw<TodoEntry[]>([]);

  readonly canAutosquash = $derived(hasAutosquashTargets(this.original));
  readonly squashGroups = $derived(squashRoles(this.todos));
  readonly dropCount = $derived(this.todos.filter(t => t.action === 'drop').length);
  readonly hasChanges = $derived(this.todos.some((t, i) => t.action !== 'pick' || t.hash !== this.original[i]?.hash));

  // Keyed by the squash-target's commit hash, not its list index: a drag
  // reorder moves a group to a different index, and an index-keyed map would
  // then compare against whatever group used to sit there and wrongly "reset"
  // the user's manually edited combined message. The hash is stable across
  // reordering, so the edit survives unless the group's composition changes.
  private readonly groupPrints = $state<Record<string, string>>({});

  constructor() {
    $effect.pre(() => {
      // Re-run when the list shape changes…
      void this.todos;
      void this.squashGroups;
      // …but don't track the writes below, or mutating todos[i].newMessage here
      // would re-trigger this same effect (read→write→read) and, when the whole
      // list is replaced on an autosquash toggle, spin into an update-depth loop
      // that wedges the component (only native controls keep working).
      untrack(() => { syncSquashMessages(this.todos, this.groupPrints); });
    });
  }

  load(picks: TodoEntry[]): void {
    this.original = picks;
    // Autosquash is on by default when fixup!/squash! commits are present;
    // the modal is a preview, so nothing is applied until "Start Rebase".
    this.setAutosquash(hasAutosquashTargets(picks));
  }

  /** Rebuild the list from the one loaded. */
  setAutosquash(on: boolean): void {
    this.autosquash = on;
    this.todos = on ? applyAutosquash(this.original) : this.original.map(t => ({ ...t }));
  }

  setAction(index: number, action: TodoEntry['action']): void {
    this.todos = setTodoAction(this.todos, index, action);
  }

  // The selection follows the dragged row, as it does for Shift+↑/↓.
  dragStart(index: number): void {
    this.dragIndex = index;
    this.selectedIndex = index;
  }

  dragOver(index: number): void {
    if (this.dragIndex === null || this.dragIndex === index) return;
    this.todos = moveTodo(this.todos, this.dragIndex, index);
    this.dragStart(index);
  }

  dragEnd(): void {
    this.dragIndex = null;
  }

  /** ↑/↓ select a row, with Shift move it, and a letter sets its action.
   *  Returns whether an action was set. */
  handleKey(e: KeyboardEvent): boolean {
    this.selectedIndex = Math.max(0, Math.min(this.selectedIndex, this.todos.length - 1));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const to = this.selectedIndex + (e.key === 'ArrowDown' ? 1 : -1);
      if (to < 0 || to >= this.todos.length) return false;
      if (e.shiftKey) this.todos = moveTodo(this.todos, this.selectedIndex, to);
      this.selectedIndex = to;
      return false;
    }
    // A letter with a modifier is a shortcut (Cmd+R, Ctrl+F), not an action.
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const action = REBASE_ACTION_KEYS[e.key.toLowerCase()];
    // squash/fixup need a kept commit above to fold into.
    if (!action || (foldsIn(action) && !canFold(this.todos, this.selectedIndex))) return false;
    e.preventDefault();
    this.setAction(this.selectedIndex, action);
    return true;
  }
}
