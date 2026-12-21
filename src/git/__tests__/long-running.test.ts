import { describe, it, expect } from 'vitest';
import { mayRunLong } from '../long-running';

describe('mayRunLong', () => {
  it('holds for commands that change the repository, not for their reading subcommands or plain reads', () => {
    const long = [['commit', '--amend'], ['rebase', '--continue'], ['stash', 'pop'], ['worktree', 'add', 'p'], ['bisect', 'good'], ['flow', 'feature', 'finish', 'x']];
    const short = [['log'], ['stash', 'list'], ['tag', '-l'], ['worktree', 'list', '--porcelain'], ['bisect', 'log'], ['flow', 'version'], ['diff'], []];
    expect(long.filter(args => !mayRunLong(args))).toEqual([]);
    expect(short.filter(mayRunLong)).toEqual([]);
  });
});
