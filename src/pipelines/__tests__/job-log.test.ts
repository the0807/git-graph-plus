import { describe, expect, it } from 'vitest';
import { cleanJobLog, MAX_LOG_BYTES } from '../job-log';

describe('cleanJobLog', () => {
  it('drops colors, timestamps, section marks and overwritten progress', () => {
    const raw = [
      '\uFEFF2026-01-01T00:00:00.1234567Z ##[group]Run npm test',
      '2026-01-01T00:00:01.1234567Z \x1b[32mok\x1b[0m done',
      '2026-01-01T00:00:01.1234567Z ##[endgroup]',
      'section_start:1700000000:build[collapsed=true]\r\x1b[0K\x1b[36;1mBuilding\x1b[0;m',
      '2026-01-01T00:00:02.123456Z 01O GitLab line',
      ' 10%\r 50%\r100%\r',
      '',
      'section_end:1700000001:build\r\x1b[0K',
      'last\r\n',
    ].join('\n');
    expect(cleanJobLog(raw)).toEqual({ lines: ['Run npm test', 'ok done', 'Building', 'GitLab line', '100%', '', 'last'], truncated: false, errors: [] });
  });

  it('finds the lines that say an error', () => {
    const lines = [
      '##[error]Process completed with exit code 1.', 'ERROR: Job failed: exit code 1', 'Error: boom', 'AssertionError: expected 2 to be 1',
      'npm ERR! code 1', 'npm error code 1', 'src/a.ts(3,4): error TS2345: no', 'fatal: not a git repository', 'error[E0308]: mismatched types',
      '0 errors', 'compiled src/error.ts', 'no error found', ' ✓ handles an Error',
    ];
    const { lines: shown, errors } = cleanJobLog(lines.join('\n'));
    expect(errors).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shown[0]).toBe('Process completed with exit code 1.');
  });

  it('does not hang on a very long line', () => {
    const start = performance.now();
    const { lines } = cleanJobLog(`error ${'1'.repeat(100_000)}`);
    expect(lines[0].length).toBeLessThan(6_000);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it('keeps the end of a long log, from a whole line on', () => {
    const { lines, truncated } = cleanJobLog(`first\n${'한글 로그\n'.repeat(300_000)}last`);
    expect(truncated).toBe(true);
    expect(lines[0]).toBe('한글 로그');
    expect(lines.at(-1)).toBe('last');
    expect(Buffer.byteLength(lines.join('\n'))).toBeLessThanOrEqual(MAX_LOG_BYTES);
  });
});
