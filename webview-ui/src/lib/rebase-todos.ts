// The interactive rebase editor's todo list: squash groups, their combined
// messages, and moving rows. Pure, so the rules are tested apart from the modal.

import type { RebaseAction } from './types';

export type TodoAction = RebaseAction;

export interface TodoEntry {
  action: TodoAction;
  hash: string;
  subject: string;
  body: string;
  author?: string;
  authorEmail?: string;
  /** Author date (ISO string). */
  date?: string;
  newMessage?: string;
  /** From an `amend!` commit: replaces the group's message (git `fixup -C`). */
  amendMessage?: string;
}

/** A row's part in a squash group: the commit others fold into, one that folds, or neither. */
export type SquashRole = 'squash-target' | 'squash-member' | 'none';

const foldsIn = (todo?: TodoEntry) => todo?.action === 'squash' || todo?.action === 'fixup';

export function squashRoles(todos: readonly TodoEntry[]): SquashRole[] {
  return todos.map((todo, i) => foldsIn(todo) ? 'squash-member' : foldsIn(todos[i + 1]) ? 'squash-target' : 'none');
}

export function fullMessage(todo: TodoEntry): string {
  return todo.body ? `${todo.subject}\n\n${todo.body}` : todo.subject;
}

/** The members folding into the target at `start`, as indices after it. */
function groupEnd(todos: readonly TodoEntry[], start: number): number {
  let i = start + 1;
  while (i < todos.length && foldsIn(todos[i])) i++;
  return i;
}

/** The combined message of the group at `start`, as git would build it:
 *  squash messages are appended, fixups dropped, and an amend! replaces all so far. */
export function squashGroupMessage(todos: readonly TodoEntry[], start: number): string {
  let parts = [fullMessage(todos[start])];
  for (let i = start + 1; i < groupEnd(todos, start); i++) {
    const todo = todos[i];
    if (todo.action === 'squash') parts.push(fullMessage(todo));
    else if (todo.amendMessage) parts = [todo.amendMessage];
  }
  return parts.join('\n\n');
}

/** Changes when the group's members or their actions change. */
export function squashFingerprint(todos: readonly TodoEntry[], start: number): string {
  let fp = todos[start].hash;
  for (let i = start + 1; i < groupEnd(todos, start); i++) fp += `|${todos[i].hash}:${todos[i].action}`;
  return fp;
}

/**
 * Keep every row's editable message in step with the list: a squash target
 * gets its group's combined message, reset only when the group changes
 * (`prints`, keyed by the target's hash so a reorder keeps an edit); members
 * and rows that aren't reworded carry none. Mutates `todos` and `prints`.
 */
export function syncSquashMessages(todos: TodoEntry[], prints: Record<string, string>): void {
  let i = 0;
  while (i < todos.length) {
    const todo = todos[i];
    if (!foldsIn(todo) && foldsIn(todos[i + 1])) {
      const fp = squashFingerprint(todos, i);
      if (prints[todo.hash] !== fp || todo.newMessage === undefined) {
        prints[todo.hash] = fp;
        todo.newMessage = squashGroupMessage(todos, i);
      }
      const end = groupEnd(todos, i);
      for (i++; i < end; i++) todos[i].newMessage = undefined;
      continue;
    }
    if (todo.action !== 'reword' && todo.newMessage !== undefined) todo.newMessage = undefined;
    i++;
  }
}

/** `todos` with the row at `from` moved to `to`. A squash or fixup can't come
 *  first (nothing to fold into), so a row that lands there becomes a pick. */
export function moveTodo(todos: readonly TodoEntry[], from: number, to: number): TodoEntry[] {
  const next = [...todos];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  if (foldsIn(next[0])) next[0] = { ...next[0], action: 'pick', newMessage: undefined };
  return next;
}
