import { describe, it, expect } from 'vitest';
import { readConfigValue } from '../config-value';
import { GitError } from '../git-error';

const gitThat = (exec: (args: string[]) => Promise<string>) => ({ exec });

describe('readConfigValue', () => {
  it('returns the trimmed value, read from the given scope', async () => {
    const seen: string[][] = [];
    const v = await readConfigValue(gitThat(async args => { seen.push(args); return 'Ada\n'; }), 'user.name', 'global');
    expect(v).toBe('Ada');
    expect(seen).toEqual([['config', '--global', '--get', 'user.name']]);
  });

  it('returns null for an unset key (exit 1) or an empty value', async () => {
    expect(await readConfigValue(gitThat(async args => { throw new GitError('', 1, args); }), 'diff.tool')).toBeNull();
    expect(await readConfigValue(gitThat(async () => '\n'), 'diff.tool')).toBeNull();
  });

  it('throws any other failure instead of reading it as unset', async () => {
    const broken = new GitError('fatal: bad config line 3', 128, ['config']);
    await expect(readConfigValue(gitThat(async () => { throw broken; }), 'diff.tool')).rejects.toBe(broken);
  });
});
