// What the Activity Log shows of the git commands the extension ran.

/** Commands the user started, as opposed to the queries that read state. */
const ACTION_PATTERNS = [
  'merge', 'rebase', 'cherry-pick', 'revert', 'reset',
  'checkout', 'branch -', 'tag ', 'push', 'pull', 'fetch',
  'stash', 'commit', 'remote add', 'remote remove',
];

export function isUserAction(command: string): boolean {
  return ACTION_PATTERNS.some(p => command.includes(p));
}

/** The command without its `git ` prefix and with long --format strings cut. */
export function friendlyCommand(command: string): string {
  return command.replace(/^git\s+/, '').replace(/--format=[^\s]+/g, '--format=…');
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}
