import { GitError } from './git-error';
import { isHashLike } from './commit-hash';
import { orphanFoldIndex, squashGroupEnd } from './squash-groups';
import { REBASE_ACTIONS, type RebaseTodoInput } from './types';

export type { RebaseTodoInput };

/** Quote `s` for a POSIX shell, as git runs `exec` lines through sh. */
function shellEscapeForExec(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

/**
 * Build a `git commit --amend` command for use in interactive rebase exec lines.
 * Single-line messages → `--no-edit -m 'msg'`.
 * Multi-line messages → POSIX printf pipeline to preserve newlines.
 * `--cleanup=whitespace` keeps lines starting with `#`, whatever commit.cleanup says.
 */
export function buildAmendCommandStr(message: string): string {
  if (!message.includes('\n')) {
    return `git commit --amend --cleanup=whitespace --no-edit -m ${shellEscapeForExec(message)}`;
  }
  const parts = message.split('\n').map(shellEscapeForExec);
  return `printf '%s\\n' ${parts.join(' ')} | git commit --amend --cleanup=whitespace -F -`;
}

/** Where the HEAD before a reworded pick is kept, inside the rebase's own
 *  state directory so git removes it when the rebase ends. */
const REWORD_BASE_FILE = '"$(git rev-parse --git-path rebase-merge/ghg-reword-base)"';

/** The exec line before a reworded pick (or squash group): records HEAD. */
export const REWORD_BASE_LINE = `exec git rev-parse HEAD > ${REWORD_BASE_FILE}`;

/**
 * The exec line after a reworded pick (or squash group): amends the message,
 * but only if the pick made a commit. A pick that turns out empty is dropped
 * (or skipped after git stops on it), leaving HEAD on the commit before, and
 * a bare amend would then rewrite that commit's message instead.
 */
function rewordLine(message: string): string {
  const amend = buildAmendCommandStr(message);
  return `exec if [ "$(git rev-parse HEAD)" != "$(cat ${REWORD_BASE_FILE})" ]; then ${amend}; fi`;
}

/**
 * The `git-rebase-todo` text for the editor's entries. Rejects an unknown
 * action, a value that is not a hash, and a squash/fixup with no kept commit
 * before it (git would fold it into the commit under the rebase). A reword, or
 * an edited squash-group message, becomes a `git commit --amend` exec line
 * after the commit(s) it rewrites, guarded by an exec line before them so it
 * amends only a commit the pick made.
 *
 * `updateRefs` (commit hash -> full branch refs) stands in for the
 * `update-ref` lines git writes under `rebase.updateRefs`, which replacing
 * git's todo would otherwise drop: each branch follows its commit, placed
 * after that commit's line (after a whole squash group for a group member).
 */
export function buildRebaseTodo(
  todos: readonly RebaseTodoInput[],
  updateRefs?: ReadonlyMap<string, readonly string[]>,
): string {
  // The list comes from the webview: check it anyway, since every line goes into git's todo.
  for (const todo of todos) {
    if (!(REBASE_ACTIONS as readonly string[]).includes(todo.action)) {
      throw new GitError(`Invalid rebase action: ${todo.action}`, null, ['rebase', '-i']);
    }
    if (!isHashLike(todo.hash, 1)) {
      throw new GitError(`Invalid commit hash: ${todo.hash}`, null, ['rebase', '-i']);
    }
  }

  if (orphanFoldIndex(todos) >= 0) {
    throw new GitError(
      'First rebase entry cannot be squash or fixup',
      null,
      ['rebase', '-i']
    );
  }

  const lines: string[] = [];
  const pushUpdateRefs = (entries: readonly RebaseTodoInput[]) => {
    for (const entry of entries) {
      for (const ref of updateRefs?.get(entry.hash) ?? []) lines.push(`update-ref ${ref}`);
    }
  };
  let i = 0;

  while (i < todos.length) {
    const todo = todos[i];

    // Squash group: a kept commit followed by one or more squash/fixup members
    // (dropped rows may stand between them).
    // Checked before the standalone reword path so that "reword + squash" honors the
    // user's typed final message instead of letting git's default-editor combine messages.
    const groupEnd = squashGroupEnd(todos, i);
    if (groupEnd > i + 1) {
      const finalMessage = (todo.message ?? todo.subject).trim();
      const messageChanged = finalMessage !== todo.subject.trim();
      const userWantsReword = todo.action === 'reword';
      // Force the final message when the user changed it OR explicitly chose reword on the target.
      // Without this, fixup-only groups would silently discard the user's edited message, and
      // squash groups would inherit git's default-editor combined message.
      const reword = finalMessage !== '' && (messageChanged || userWantsReword);
      if (reword) lines.push(REWORD_BASE_LINE);
      // reword as a group target is equivalent to pick + amend, which we already do via exec below.
      const targetAction = todo.action === 'reword' ? 'pick' : todo.action;
      lines.push(`${targetAction} ${todo.hash}`);
      const group = todos.slice(i, groupEnd);
      for (const member of group.slice(1)) lines.push(`${member.action} ${member.hash}`);
      if (reword) lines.push(rewordLine(finalMessage));
      pushUpdateRefs(group);
      i = groupEnd;
      continue;
    }

    // Standalone reword (no squash/fixup following).
    if (todo.action === 'reword') {
      const msg = (todo.message ?? todo.subject).trim();
      if (msg) lines.push(REWORD_BASE_LINE);
      lines.push(`pick ${todo.hash}`);
      if (msg) lines.push(rewordLine(msg));
      pushUpdateRefs([todo]);
      i++;
      continue;
    }
    lines.push(`${todo.action} ${todo.hash}`);
    pushUpdateRefs([todo]);
    i++;
  }

  return lines.join('\n') + '\n';
}
