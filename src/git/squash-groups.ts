import type { RebaseAction } from './types';

// How an interactive rebase groups its rows, shared by the todo writer and the
// editor so both agree on what a squash folds into. git applies nothing for a
// `drop`, so a squash after one folds into the commit before it.

interface TodoRow { action: RebaseAction }

export function foldsIn(action: RebaseAction): boolean {
  return action === 'squash' || action === 'fixup';
}

/** The index after the last row folding into the commit at `start`, dropped
 *  rows between them included; `start + 1` when nothing folds into it. */
export function squashGroupEnd(todos: readonly TodoRow[], start: number): number {
  let end = start + 1;
  if (todos[start].action === 'drop' || foldsIn(todos[start].action)) return end;
  for (let i = start + 1; i < todos.length; i++) {
    const { action } = todos[i];
    if (foldsIn(action)) end = i + 1;
    else if (action !== 'drop') break;
  }
  return end;
}

/** The first commit the rebase applies when it is a squash or fixup, which
 *  has nothing to fold into; -1 when the list is fine. */
export function orphanFoldIndex(todos: readonly TodoRow[]): number {
  const first = todos.findIndex(todo => todo.action !== 'drop');
  return first >= 0 && foldsIn(todos[first].action) ? first : -1;
}
