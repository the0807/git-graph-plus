import { describe, expect, it } from 'vitest';
import { changeCounts } from '../change-counts';
import { parseStatusPorcelainZ, uncommittedFiles } from '../git-parser';

const count = (...records: string[]) => changeCounts(uncommittedFiles(parseStatusPorcelainZ(records.map(r => `${r}\0`).join(''))));

describe('changeCounts', () => {
  it('counts a file with staged and other changes once in the total', () => {
    expect(count('MM both', 'M  staged', ' M edited')).toEqual({ staged: 2, unstaged: 2, total: 3, modified: 3, added: 0, deleted: 0 });
    expect(count()).toEqual({ staged: 0, unstaged: 0, total: 0, modified: 0, added: 0, deleted: 0 });
  });

  it.each([
    ['added', ['?? new', 'A  new', 'AM new', '?? nested/']],
    ['deleted', [' D gone', 'D  gone', 'MD gone']],
    ['modified', [' M a', 'UU a', 'DU a', 'UD a', ' T a']],
  ] as const)('takes as %s', (kind, records) => {
    for (const record of records) expect(count(record), record).toMatchObject({ total: 1, [kind]: 1 });
  });

  it('takes a renamed file, and one that is back after its delete was staged, as modified', () => {
    expect(count('R  new', 'old')).toMatchObject({ total: 1, modified: 1 });
    expect(count('D  back', '?? back')).toMatchObject({ staged: 1, unstaged: 1, total: 1, modified: 1 });
  });
});
