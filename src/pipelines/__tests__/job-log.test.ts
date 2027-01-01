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
    expect(cleanJobLog(raw)).toEqual({ lines: ['Run npm test', 'ok done', 'Building', 'GitLab line', '100%', '', 'last'], truncated: false, errors: [], markedErrors: [], marks: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'run' }], colors: [[1, 0, 2, 3], [2, 0, 8, 39]] });
  });

  it('marks where GitHub starts a step, by the lines that are left', () => {
    const raw = [
      '00:00:01.5000000Z Complete job name: test', '00:00:01.9000000Z ##[group]Run npm test', '00:00:02.0000000Z ##[group]Runner info', '00:00:02.0000000Z ##[endgroup]',
      '00:00:03.1000000Z echo "##[group]Run x"', '00:00:04.0000000Z Post job cleanup.', '00:00:05.0000000Z Cleaning up orphan processes',
    ].map(line => `2026-01-01T${line}`).join('\n');
    expect(cleanJobLog(raw).marks).toEqual([
      { line: 1, at: '2026-01-01T00:00:01Z', kind: 'run' }, { line: 4, at: '2026-01-01T00:00:04Z', kind: 'post' }, { line: 5, at: '2026-01-01T00:00:05Z', kind: 'end' },
    ]);
  });

  it('finds the lines that say an error', () => {
    const lines = [
      '##[error]Process completed with exit code 1.', 'ERROR: Job failed: exit code 1', 'Error: boom', 'AssertionError: expected 2 to be 1',
      'npm ERR! code 1', 'npm error code 1', 'src/a.ts(3,4): error TS2345: no', 'fatal: not a git repository', 'error[E0308]: mismatched types',
      '0 errors', 'compiled src/error.ts', 'no error found', ' ✓ handles an Error',
    ];
    const { lines: shown, errors, markedErrors } = cleanJobLog(lines.join('\n'));
    expect(errors).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(markedErrors).toEqual([0]);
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
