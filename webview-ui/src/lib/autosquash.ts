/**
 * Client-side autosquash arrangement for the interactive rebase UI.
 *
 * Mirrors `git rebase --autosquash`: `fixup! <subject>` / `squash! <subject>` /
 * `amend! <subject>` commits are moved directly below the commit they target
 * and their action is set to `fixup` / `squash` / `fixup` (with `amendMessage`). The actual rebase is still applied through the
 * existing interactiveRebase path — this only rearranges the todo list.
 */

import { fullMessage } from '../../../src/git/commit-message';
import type { RebaseAction } from './types';
import { isHashLike } from '../../../src/git/commit-hash';

export interface AutosquashTodo {
  action: RebaseAction;
  hash: string;
  subject: string;
  body: string;
  newMessage?: string;
  /**
   * Set on a `fixup` placed from an `amend!` commit (git's `fixup -C`): the
   * message that replaces the group's message so far.
   */
  amendMessage?: string;
}

const PREFIX_RE = /^(fixup|squash|amend)! (.+)$/;

interface Parsed {
  kind: 'fixup' | 'squash' | 'amend';
  /** The subject the prefix points at (the text after `fixup! `/`squash! `/`amend! `). */
  target: string;
}

function parsePrefix(subject: string): Parsed | null {
  const m = PREFIX_RE.exec(subject);
  if (!m) return null;
  return { kind: m[1] as 'fixup' | 'squash' | 'amend', target: m[2] };
}

/** True if any todo is a `fixup!` / `squash!` / `amend!` commit that could be autosquashed. */
export function hasAutosquashTargets(todos: AutosquashTodo[]): boolean {
  return todos.some(t => parsePrefix(t.subject) !== null);
}

/**
 * Returns a new todo array with fixup!/squash!/amend! commits grouped under
 * their targets. Non-matching commits keep their relative order. A prefix
 * commit with no preceding target is left as `pick` in place. The target is
 * found the way git's sequencer does: exact subject, then abbreviated hash,
 * then the first earlier subject that starts with the text.
 *
 * `amend!` commits are the `git commit --fixup=amend:<hash>` form: their
 * changes fold into the target like a `fixup`, and their body (the text after
 * `amend! <subject>`) is carried as `amendMessage` so the rebase UI uses it as
 * the group's message, matching git's own `fixup -C` autosquash behaviour.
 */
export function applyAutosquash<T extends AutosquashTodo>(todos: T[]): T[] {
  // Resolve each commit's "match key": the subject git would compare against.
  // For a prefix commit, that is the inner target subject; chaining
  // (`fixup! fixup! X`) collapses to the innermost subject so the whole chain
  // lands on the same target group.
  const matchKey = (subject: string): string => {
    let s = subject;
    let parsed = parsePrefix(s);
    while (parsed) {
      s = parsed.target;
      parsed = parsePrefix(s);
    }
    return s;
  };

  // Build the result by walking the original order. Groups are keyed by the
  // hash of the commit that anchors them; a commit folded into a group maps
  // to that group's anchor, so a later prefix naming it joins the same group.
  const result: T[] = [];
  // Index in `result` of the last todo belonging to each group (by anchor hash).
  const groupEnd = new Map<string, number>();
  const groupOf = new Map<string, string>();
  // git keeps the first commit per subject, so a later commit with a
  // duplicate subject never becomes a target by subject.
  const subjectOwner = new Map<string, string>();
  const earlier: T[] = [];

  // The commit a prefix points at, as git's sequencer looks it up: an exact
  // subject, else an abbreviated hash of an earlier commit, else the first
  // earlier commit whose subject starts with the text.
  const findTarget = (target: string): string | undefined => {
    const owner = subjectOwner.get(target);
    if (owner) return owner;
    if (isHashLike(target, 4)) {
      const lower = target.toLowerCase();
      const byHash = earlier.find(t => t.hash.toLowerCase().startsWith(lower));
      if (byHash) return byHash.hash;
    }
    return earlier.find(t => t.subject.startsWith(target))?.hash;
  };

  const anchor = (todo: T) => {
    result.push({ ...todo });
    groupEnd.set(todo.hash, result.length - 1);
    if (!subjectOwner.has(todo.subject)) subjectOwner.set(todo.subject, todo.hash);
  };

  for (const todo of todos) {
    const parsed = parsePrefix(todo.subject);
    const target = parsed ? findTarget(matchKey(todo.subject)) : undefined;
    const root = target === undefined ? undefined : groupOf.get(target) ?? target;
    const insertAfter = root === undefined ? undefined : groupEnd.get(root);
    if (parsed && root !== undefined && insertAfter !== undefined) {
      const amendMessage = parsed.kind === 'amend' ? todo.body?.trim() || undefined : undefined;
      const placed: T = {
        ...todo,
        action: parsed.kind === 'amend' ? 'fixup' : parsed.kind,
        newMessage: undefined,
        amendMessage,
      };
      result.splice(insertAfter + 1, 0, placed);
      // Shift group-end indices that sit after the insertion point, then
      // extend this group's end to the freshly placed member.
      for (const [k, idx] of groupEnd) {
        if (idx > insertAfter) groupEnd.set(k, idx + 1);
      }
      groupEnd.set(root, insertAfter + 1);
      groupOf.set(todo.hash, root);
    } else {
      // A regular commit, or a prefix commit with no earlier target (left as
      // pick where it is): either anchors a group of its own.
      anchor(todo);
    }
    earlier.push(todo);
  }

  // Guard: the first todo can never be squash/fixup.
  if (result.length > 0 && (result[0].action === 'squash' || result[0].action === 'fixup')) {
    result[0] = { ...result[0], action: 'pick', newMessage: undefined };
  }

  return result;
}

/**
 * The message to prefill when creating an `amend!` marker for a commit. Like
 * `git commit --fixup=amend:<hash>`, an `amend!` target contributes only its
 * body (its own new message), so chained amends don't copy the marker line.
 */
export function amendPrefillMessage(subject: string, body: string): string {
  if (subject.startsWith('amend! ')) return body;
  return fullMessage({ subject, body });
}
