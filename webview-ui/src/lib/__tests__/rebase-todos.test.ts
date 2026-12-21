import { describe, it, expect } from 'vitest';
import { canFold, moveTodo, setTodoAction, squashGroupMessage, squashRoles, syncSquashMessages, type TodoEntry } from '../rebase-todos';
import type { RebaseAction } from '../types';

const todo = (hash: string, action: RebaseAction = 'pick', over: Partial<TodoEntry> = {}): TodoEntry =>
  ({ hash, action, subject: `s-${hash}`, body: '', ...over });

describe('squashRoles', () => {
  it('marks the target a squash or fixup folds into', () => {
    expect(squashRoles([todo('a'), todo('b', 'squash'), todo('c', 'fixup'), todo('d')]))
      .toEqual(['squash-target', 'squash-member', 'squash-member', 'none']);
  });

  it('looks past a dropped row for the target, as git does', () => {
    expect(squashRoles([todo('a'), todo('b', 'drop'), todo('c', 'squash'), todo('d', 'drop'), todo('e')]))
      .toEqual(['squash-target', 'none', 'squash-member', 'none', 'none']);
  });
});

describe('squashGroupMessage', () => {
  it('appends squash messages and drops fixups', () => {
    const todos = [todo('a', 'pick', { body: 'body' }), todo('b', 'fixup'), todo('c', 'squash'), todo('d')];
    expect(squashGroupMessage(todos, 0)).toBe('s-a\n\nbody\n\ns-c');
  });

  it('lets an amend! replace everything before it', () => {
    const todos = [todo('a'), todo('b', 'squash'), todo('c', 'fixup', { amendMessage: 'new' }), todo('d', 'squash')];
    expect(squashGroupMessage(todos, 0)).toBe('new\n\ns-d');
  });

  it('leaves a dropped commit out', () => {
    const todos = [todo('a'), todo('b', 'drop', { amendMessage: 'gone' }), todo('c', 'squash')];
    expect(squashGroupMessage(todos, 0)).toBe('s-a\n\ns-c');
  });
});

describe('syncSquashMessages', () => {
  it('fills the target, clears members and rows not reworded', () => {
    const todos = [todo('a'), todo('b', 'squash', { newMessage: 'x' }), todo('c', 'pick', { newMessage: 'stale' }), todo('d', 'reword', { newMessage: 'kept' })];
    syncSquashMessages(todos, {});
    expect(todos.map(t => t.newMessage)).toEqual(['s-a\n\ns-b', undefined, undefined, 'kept']);
  });

  it('keeps an edited message until the group changes, even after a reorder', () => {
    const prints: Record<string, string> = {};
    let todos = [todo('z'), todo('a'), todo('b', 'squash')];
    syncSquashMessages(todos, prints);
    todos[1].newMessage = 'edited';
    todos = moveTodo(todos, 0, 2);
    syncSquashMessages(todos, prints);
    expect(todos[0].newMessage).toBe('edited');
    todos[1] = { ...todos[1], action: 'fixup' };
    syncSquashMessages(todos, prints);
    expect(todos[0].newMessage).toBe('s-a');
  });
});

describe('moveTodo', () => {
  it('moves a row without touching the input', () => {
    const todos = [todo('a'), todo('b'), todo('c')];
    expect(moveTodo(todos, 2, 0).map(t => t.hash)).toEqual(['c', 'a', 'b']);
    expect(todos.map(t => t.hash)).toEqual(['a', 'b', 'c']);
  });

  it('turns a squash moved to the top into a pick', () => {
    const moved = moveTodo([todo('a'), todo('b', 'squash', { newMessage: 'm' })], 1, 0);
    expect(moved[0]).toMatchObject({ hash: 'b', action: 'pick', newMessage: undefined });
  });
});

describe('a squash with nothing kept above it', () => {
  it('cannot be chosen', () => {
    const todos = [todo('a', 'drop'), todo('b'), todo('c')];
    expect(todos.map((_, i) => canFold(todos, i))).toEqual([false, false, true]);
  });

  it('becomes a pick when the commit it folded into is dropped or moved below it', () => {
    const todos = [todo('a'), todo('b', 'squash'), todo('c', 'fixup')];
    expect(setTodoAction(todos, 0, 'drop').map(t => t.action)).toEqual(['drop', 'pick', 'fixup']);
    expect(moveTodo([todo('x', 'drop'), ...todos], 1, 2).map(t => t.action)).toEqual(['drop', 'pick', 'pick', 'fixup']);
  });
});
