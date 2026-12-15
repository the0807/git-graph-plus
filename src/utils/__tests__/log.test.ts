import { describe, it, expect, vi, afterEach } from 'vitest';
import { logWarning, setLogSink } from '../log';

describe('logWarning', () => {
  afterEach(() => { setLogSink(null); vi.restoreAllMocks(); });

  it('writes what failed and the error message to the sink', () => {
    const lines: string[] = [];
    setLogSink(line => lines.push(line));
    logWarning('failed to list stashes', new Error('fatal: bad ref'));
    logWarning('flow init check failed', 'not a git-flow repo');
    logWarning('external difftool exited with code 1');
    expect(lines).toEqual([
      'failed to list stashes: fatal: bad ref',
      'flow init check failed: not a git-flow repo',
      'external difftool exited with code 1',
    ]);
  });

  it('falls back to the console without a sink', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    logWarning('refresh failed', new Error('boom'));
    expect(warn).toHaveBeenCalledWith('Git Graph+: refresh failed: boom');
  });
});
