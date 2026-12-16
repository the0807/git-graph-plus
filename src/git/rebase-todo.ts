import { GitError } from './git-error';

/** One entry of the interactive rebase editor's list. */
export interface RebaseTodoInput {
  action: string;
  hash: string;
  subject: string;
  /** The message the user typed, for a reword or a squash group's target. */
  message?: string;
}

/** Quote `s` for a POSIX shell, as git runs `exec` lines through sh. */
function shellEscapeForExec(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

/**
 * Build a `git commit --amend` command for use in interactive rebase exec lines.
 * Single-line messages → `--no-edit -m 'msg'`.
 * Multi-line messages → POSIX printf pipeline to preserve newlines.
 */
export function buildAmendCommandStr(message: string, escape: (s: string) => string): string {
  if (!message.includes('\n')) {
    return `git commit --amend --no-edit -m ${escape(message)}`;
  }
  const parts = message.split('\n').map(l => escape(l));
  return `printf '%s\\n' ${parts.join(' ')} | git commit --amend -F -`;
}

/** Amend command for an interactive rebase exec line. */
function buildAmendCommand(message: string): string {
  return buildAmendCommandStr(message, shellEscapeForExec);
}

/**
 * The `git-rebase-todo` text for the editor's entries. Rejects an unknown
 * action, a value that is not a hash, and a list that starts with
 * squash/fixup. A reword, or an edited squash-group message, becomes an
 * `exec git commit --amend` line after the commit(s) it rewrites.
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
  // Validate inputs to prevent injection
  const validActions = ['pick', 'squash', 'fixup', 'reword', 'edit', 'drop'];
  for (const todo of todos) {
    if (!validActions.includes(todo.action)) {
      throw new GitError(`Invalid rebase action: ${todo.action}`, null, ['rebase', '-i']);
    }
    if (!/^[0-9a-f]+$/i.test(todo.hash)) {
      throw new GitError(`Invalid commit hash: ${todo.hash}`, null, ['rebase', '-i']);
    }
  }

  if (todos.length > 0 && (todos[0].action === 'squash' || todos[0].action === 'fixup')) {
    throw new GitError(
      'First rebase entry cannot be squash or fixup',
      null,
      ['rebase', '-i']
    );
  }

  const isSquashLike = (a: string) => a === 'squash' || a === 'fixup';
  const lines: string[] = [];
  const pushUpdateRefs = (entries: readonly RebaseTodoInput[]) => {
    for (const entry of entries) {
      for (const ref of updateRefs?.get(entry.hash) ?? []) lines.push(`update-ref ${ref}`);
    }
  };
  let i = 0;

  while (i < todos.length) {
    const todo = todos[i];

    // Squash group: a non-squash target followed by one or more squash/fixup members.
    // Checked before the standalone reword path so that "reword + squash" honors the
    // user's typed final message instead of letting git's default-editor combine messages.
    const isGroupTarget =
      !isSquashLike(todo.action) &&
      i + 1 < todos.length &&
      isSquashLike(todos[i + 1].action);

    if (isGroupTarget) {
      // reword as a group target is equivalent to pick + amend, which we already do via exec below.
      const targetAction = todo.action === 'reword' ? 'pick' : todo.action;
      lines.push(`${targetAction} ${todo.hash}`);

      const finalMessage = (todo.message ?? todo.subject).trim();
      const messageChanged = finalMessage !== todo.subject.trim();
      const userWantsReword = todo.action === 'reword';
      const groupStart = i;
      i++;
      while (i < todos.length && isSquashLike(todos[i].action)) {
        lines.push(`${todos[i].action} ${todos[i].hash}`);
        i++;
      }
      // Force the final message when the user changed it OR explicitly chose reword on the target.
      // Without this, fixup-only groups would silently discard the user's edited message, and
      // squash groups would inherit git's default-editor combined message.
      if (finalMessage && (messageChanged || userWantsReword)) {
        lines.push(`exec ${buildAmendCommand(finalMessage)}`);
      }
      pushUpdateRefs(todos.slice(groupStart, i));
      continue;
    }

    // Standalone reword (no squash/fixup following).
    if (todo.action === 'reword') {
      const msg = (todo.message ?? todo.subject).trim();
      lines.push(`pick ${todo.hash}`);
      if (msg) {
        lines.push(`exec ${buildAmendCommand(msg)}`);
      }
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
