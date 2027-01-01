import { describe, expect, it } from 'vitest';
import { AnsiReader, BOLD, DIM } from '../log-colors';
import { cleanJobLog, MAX_COLORS } from '../job-log';

const E = '\x1b[';
const read = (line: string) => new AnsiReader().read(line);

describe('AnsiReader', () => {
  it('takes the 16 colors, bold and dim', () => {
    expect(read(`${E}31mred${E}0m x`)).toEqual({ text: 'red x', colors: [[0, 3, 2]] });
    expect(read(`a${E}92mb${E}39mc`)).toEqual({ text: 'abc', colors: [[1, 2, 11]] });
    expect(read(`${E}1mb${E}2;36mc${E}22md${E}me`)).toEqual({ text: 'bcde', colors: [[0, 1, BOLD], [1, 2, BOLD | DIM | 7], [2, 3, 7]] });
  });

  it('leaves other colors and styles, and does not read their numbers as its own', () => {
    for (const code of ['38;5;31', '38;2;31;32;33', '48;5;31', '48;2;31;32;1', '41', '4', '38:2::31:32:33', '38']) expect(read(`${E}${code}mx`), code).toEqual({ text: 'x', colors: [] });
    expect(read(`${E}38;5;9;1mx`).colors).toEqual([[0, 1, BOLD]]);
    expect(read(`${E}31;38;5;9mx`).colors).toEqual([]);
  });

  it('drops what else a terminal is told', () => {
    expect(read(`${E}2K\x1b]8;;https://x\x07link\x1b]8;;\x07\x1bM${E}1G`)).toEqual({ text: 'link', colors: [] });
  });

  it('goes on in the next line', () => {
    const reader = new AnsiReader();
    expect([`${E}31ma`, 'b', `c${E}0md`].map(line => reader.read(line).colors)).toEqual([[[0, 1, 2]], [[0, 1, 2]], [[0, 1, 2]]]);
  });
});

describe('the colors of a log', () => {
  const colors = (raw: string) => { const { lines, colors } = cleanJobLog(raw); return colors.map(([line, start, end, style]) => [lines[line].slice(start, end), style]); };

  it('stay with their text whatever is cut before it', () => {
    expect(colors([
      `2026-01-01T00:00:00.1Z ${E}32mok${E}0m done`, `2026-01-01T00:00:00.1Z ##[error]no ${E}31mgood${E}0m`, `section_start:1:b\r${E}0K${E}36;1mBuild${E}0;m`,
      `${E}33m10%${E}0m\r x ${E}32m100%${E}0m\r`, '##[endgroup]', `${E}35mlast${E}0m`,
    ].join('\n'))).toEqual([['ok', 3], ['good', 2], ['Build', BOLD | 7], ['100%', 3], ['last', 6]]);
    expect(colors(`${E}31m##[error]bad`)).toEqual([['bad', 2]]);
  });

  it('end where a long line is cut', () => {
    const [[line, start, end]] = cleanJobLog(`${E}31m${'x'.repeat(9_000)}`).colors;
    expect([line, start, end]).toEqual([0, 0, 5_000]);
  });

  it('are not without end', () => {
    expect(cleanJobLog(`${E}31ma${E}0m`.repeat(10) + `\n${`${E}31ma${E}0mb`.repeat(200)}`.repeat(1_100)).colors.length).toBeLessThanOrEqual(MAX_COLORS);
  });
});
