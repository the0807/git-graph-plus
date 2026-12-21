/** Commands that can check files out, run hooks or wait for a signing prompt. */
const LONG_COMMANDS: ReadonlySet<string> = new Set([
  'add', 'am', 'apply', 'bisect', 'checkout', 'cherry-pick', 'commit', 'flow', 'merge',
  'rebase', 'reset', 'restore', 'revert', 'stash', 'tag', 'worktree',
]);

/** Their subcommands that only read. */
const READS: Readonly<Record<string, readonly string[]>> = {
  bisect: ['log'],
  flow: ['version'],
  stash: ['list', 'show'],
  tag: ['-l'],
  worktree: ['list'],
};

/**
 * Whether a git command changes the repository in a way that can take long
 * for good reasons (a slow hook, a passphrase prompt, a large checkout).
 * Killing one part way leaves a half-done rebase or a stale index.lock, so it
 * gets more time than a read.
 */
export function mayRunLong(args: readonly string[]): boolean {
  const [command = '', subcommand = ''] = args;
  return LONG_COMMANDS.has(command) && !READS[command]?.includes(subcommand);
}
