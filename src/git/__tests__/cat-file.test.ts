import { describe, it, expect } from 'vitest';
import { parseBatchCheck } from '../cat-file';

describe('parseBatchCheck', () => {
  it('reads found objects and turns missing, ambiguous and absent lines into null', () => {
    const out = [
      `${'a'.repeat(40)} commit 250`,
      'HEAD~9 missing',
      'abc ambiguous',
      `${'b'.repeat(40)} blob 12`,
    ].join('\n') + '\n';
    expect(parseBatchCheck(out, 5)).toEqual([
      { type: 'commit', size: 250 },
      null,
      null,
      { type: 'blob', size: 12 },
      null,
    ]);
  });

  it('treats a missing name that holds spaces as missing', () => {
    expect(parseBatchCheck('feature x missing\n', 1)).toEqual([null]);
  });
});
