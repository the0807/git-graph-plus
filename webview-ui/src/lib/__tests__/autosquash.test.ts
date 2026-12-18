import { describe, it, expect } from 'vitest';
import { amendPrefillMessage, applyAutosquash, hasAutosquashTargets, type AutosquashTodo } from '../autosquash';

// Helper: build a pick todo from a subject (hash derived from subject for readability).
function pick(hash: string, subject: string, body = ''): AutosquashTodo {
  return { action: 'pick', hash, subject, body };
}

// Compact view for asserting order + action.
const view = (todos: AutosquashTodo[]) => todos.map(t => `${t.action}:${t.hash}`);

describe('hasAutosquashTargets', () => {
  it('is false when no fixup!/squash! commits are present', () => {
    expect(hasAutosquashTargets([pick('a', 'Add feature'), pick('b', 'Add tests')])).toBe(false);
  });

  it('is true when a fixup! commit is present', () => {
    expect(hasAutosquashTargets([pick('a', 'Add feature'), pick('b', 'fixup! Add feature')])).toBe(true);
  });

  it('is true when a squash! commit is present', () => {
    expect(hasAutosquashTargets([pick('a', 'Add feature'), pick('b', 'squash! Add feature')])).toBe(true);
  });

  it('is true when an amend! commit is present', () => {
    expect(hasAutosquashTargets([pick('a', 'Add feature'), pick('b', 'amend! Add feature')])).toBe(true);
  });
});

describe('applyAutosquash', () => {
  it('moves a fixup! commit directly below its target and sets action=fixup', () => {
    const todos = [
      pick('a', 'Add feature'),
      pick('b', 'Unrelated work'),
      pick('c', 'fixup! Add feature'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'fixup:c', 'pick:b']);
  });

  it('sets action=squash for a squash! commit', () => {
    const todos = [
      pick('a', 'Add feature'),
      pick('b', 'squash! Add feature'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'squash:b']);
  });

  it('places multiple fixups for the same target in encountered order after it', () => {
    const todos = [
      pick('a', 'Add feature'),
      pick('b', 'Other'),
      pick('c', 'fixup! Add feature'),
      pick('d', 'fixup! Add feature'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'fixup:c', 'fixup:d', 'pick:b']);
  });

  it('chains fixup! of a fixup! onto the same group', () => {
    const todos = [
      pick('a', 'Add feature'),
      pick('b', 'fixup! Add feature'),
      pick('c', 'fixup! fixup! Add feature'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'fixup:b', 'fixup:c']);
  });

  it('matches a target named by abbreviated hash, as git does', () => {
    const todos = [
      pick('a1b2c3d4e5', 'Add feature'),
      pick('b', 'Unrelated work'),
      pick('c', 'fixup! a1b2c3d'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a1b2c3d4e5', 'fixup:c', 'pick:b']);
  });

  it('falls back to the first earlier subject the target starts, as git does', () => {
    const todos = [
      pick('a', 'Add login form with validation'),
      pick('b', 'Unrelated work'),
      pick('c', 'squash! Add login'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'squash:c', 'pick:b']);
  });

  it('prefers an exact subject over a commit whose subject only starts with it', () => {
    const todos = [
      pick('a', 'Add login form'),
      pick('b', 'Add login'),
      pick('c', 'fixup! Add login'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'pick:b', 'fixup:c']);
  });

  it('leaves an unmatched fixup! as pick in place', () => {
    const todos = [
      pick('a', 'Add feature'),
      pick('b', 'fixup! Nonexistent commit'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'pick:b']);
  });

  it('attaches to the oldest commit when several share the target subject (like git)', () => {
    const todos = [
      pick('a', 'dup'),
      pick('b', 'other'),
      pick('c', 'dup'),
      pick('d', 'fixup! dup'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'fixup:d', 'pick:b', 'pick:c']);
  });

  it('keeps later fixups for a duplicated subject on the oldest commit too', () => {
    const todos = [
      pick('a', 'dup'),
      pick('b', 'fixup! dup'),
      pick('c', 'dup'),
      pick('d', 'squash! dup'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'fixup:b', 'squash:d', 'pick:c']);
  });

  it('preserves the relative order of non-matching commits', () => {
    const todos = [
      pick('a', 'First'),
      pick('b', 'Second'),
      pick('c', 'fixup! First'),
      pick('d', 'Third'),
    ];
    expect(view(applyAutosquash(todos))).toEqual(['pick:a', 'fixup:c', 'pick:b', 'pick:d']);
  });

  it('does not let the first todo become a fixup/squash (matches HEAD~ boundary)', () => {
    // A fixup! whose only possible target is itself first → stays pick, never first squash.
    const todos = [
      pick('a', 'fixup! Add feature'),
      pick('b', 'Add feature'),
    ];
    const result = applyAutosquash(todos);
    expect(result[0].action).toBe('pick');
  });

  it('turns a first todo that already arrives as fixup back into pick', () => {
    // Exercises the guard itself: nothing above it to fold into.
    const result = applyAutosquash([{ ...pick('a', 'Add feature'), action: 'fixup' }, pick('b', 'Other')]);
    expect(view(result)).toEqual(['pick:a', 'pick:b']);
  });

  it('folds an amend! commit in as fixup carrying its body as the amend message', () => {
    const todos = [
      pick('a', 'Add feature'),
      pick('c', 'Unrelated'),
      pick('b', 'amend! Add feature', 'Rewritten feature message'),
    ];
    const result = applyAutosquash(todos);

    expect(view(result)).toEqual(['pick:a', 'fixup:b', 'pick:c']);
    expect(result[1].amendMessage).toBe('Rewritten feature message');
    expect(result[0].newMessage).toBeUndefined();
  });

  it('folds an amend! commit with an empty body in as a plain fixup', () => {
    const todos = [
      pick('a', 'Add feature'),
      pick('b', 'amend! Add feature'),
    ];
    const result = applyAutosquash(todos);

    expect(view(result)).toEqual(['pick:a', 'fixup:b']);
    expect(result[1].amendMessage).toBeUndefined();
  });
});

describe('amendPrefillMessage', () => {
  it('uses the full message of a regular commit', () => {
    expect(amendPrefillMessage('Add feature', 'Details')).toBe('Add feature\n\nDetails');
    expect(amendPrefillMessage('Add feature', '')).toBe('Add feature');
  });

  it('uses only the body of an amend! commit, like git --fixup=amend', () => {
    expect(amendPrefillMessage('amend! Add feature', 'Better feature\n\nMore')).toBe('Better feature\n\nMore');
  });
});

