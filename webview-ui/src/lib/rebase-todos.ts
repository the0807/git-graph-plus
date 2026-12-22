// The interactive rebase editor's todo list: squash groups, their combined
// messages, and moving rows. Pure, so the rules are tested apart from the modal.

import { foldedMessage, fullMessage } from '../../../src/git/commit-message';
import { foldsIn, orphanFoldIndex, squashGroupEnd } from '../../../src/git/squash-groups';
import type { RebaseAction } from './types';

export interface TodoEntry {
  action: RebaseAction;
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

export function squashRoles(todos: readonly TodoEntry[]): SquashRole[] {
  return todos.map((todo, i) => foldsIn(todo.action) ? 'squash-member' : squashGroupEnd(todos, i) > i + 1 ? 'squash-target' : 'none');
}

/** Whether the row at `index` can be a squash or fixup: some row above it is kept. */
export function canFold(todos: readonly TodoEntry[], index: number): boolean {
  return todos.slice(0, index).some(todo => todo.action !== 'drop');
}

/** The combined message of the group at `start`, as git would build it:
 *  squash messages are appended, fixups dropped, and an amend! replaces all so far. */
export function squashGroupMessage(todos: readonly TodoEntry[], start: number): string {
  let parts = [fullMessage(todos[start])];
  for (const todo of todos.slice(start + 1, squashGroupEnd(todos, start))) {
    if (todo.action === 'squash') parts.push(foldedMessage(todo));
    else if (todo.action === 'fixup' && todo.amendMessage) parts = [todo.amendMessage];
  }
  return parts.filter(Boolean).join('\n\n');
}

/** Changes when the group's members or their actions change. */
export function squashFingerprint(todos: readonly TodoEntry[], start: number): string {
  let fp = todos[start].hash;
  for (const todo of todos.slice(start + 1, squashGroupEnd(todos, start))) {
    if (foldsIn(todo.action)) fp += `|${todo.hash}:${todo.action}`;
  }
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
    const end = squashGroupEnd(todos, i);
    if (end > i + 1) {
      const fp = squashFingerprint(todos, i);
      if (prints[todo.hash] !== fp || todo.newMessage === undefined) {
        prints[todo.hash] = fp;
        todo.newMessage = squashGroupMessage(todos, i);
      }
      for (i++; i < end; i++) todos[i].newMessage = undefined;
      continue;
    }
    if (todo.action !== 'reword' && todo.newMessage !== undefined) todo.newMessage = undefined;
    i++;
  }
}

/** `todos` with its first kept row made a pick if it was a squash or fixup,
 *  which would have nothing to fold into. */
function withoutOrphanFold(todos: TodoEntry[]): TodoEntry[] {
  const orphan = orphanFoldIndex(todos);
  if (orphan >= 0) todos[orphan] = { ...todos[orphan], action: 'pick', newMessage: undefined };
  return todos;
}

/** `todos` with the row at `from` moved to `to`. */
export function moveTodo(todos: readonly TodoEntry[], from: number, to: number): TodoEntry[] {
  const next = [...todos];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return withoutOrphanFold(next);
}

/** `todos` with the row at `index` set to `action`; a reword starts from the
 *  commit's own message. */
export function setTodoAction(todos: readonly TodoEntry[], index: number, action: RebaseAction): TodoEntry[] {
  const next = [...todos];
  next[index] = { ...next[index], action, newMessage: action === 'reword' ? fullMessage(next[index]) : undefined };
  return withoutOrphanFold(next);
}
