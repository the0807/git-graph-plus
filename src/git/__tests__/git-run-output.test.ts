import { describe, expect, it } from 'vitest';
import { GitError } from '../git-error';
import { gitOutput } from '../git-run-output';

const result = (stdout: Buffer, code: number | null = 0, stderr = '') => ({ code, stdout, stderr: Buffer.from(stderr) });

describe('gitOutput', () => {
  it('decodes as the caller asked', () => {
    const bytes = Buffer.from([0xe9, 0x0a]);
    expect(gitOutput([], result(Buffer.from('한\n')), { fallbackEncoding: null })).toBe('한\n');
    expect(gitOutput([], result(bytes), { decode: 'content', fallbackEncoding: 'windows-1252' })).toBe('é\n');
    expect(gitOutput([], result(bytes), { decode: 'binary', fallbackEncoding: null })).toBe('\xe9\n');
    expect(gitOutput([], result(bytes), { decode: 'base64', fallbackEncoding: null })).toBe('6Qo=');
  });

  it('throws what git said when it failed, with its output', () => {
    try {
      gitOutput(['merge', 'x'], result(Buffer.from('CONFLICT'), 1, 'failed'), { fallbackEncoding: null });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GitError);
      expect(err).toMatchObject({ stderr: 'failed', exitCode: 1, args: ['merge', 'x'], stdout: 'CONFLICT' });
    }
  });
});
