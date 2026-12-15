import { describe, it, expect } from 'vitest';
import { parseNameStatus } from '../git-diff';

describe('parseNameStatus', () => {
  it('returns the new path for renames and copies, exposing oldPath', () => {
    // git emits `R<score>\t<old>\t<new>` / `C<score>\t<old>\t<new>` for
    // renames and copies, and `<status>\t<path>` for everything else.
    const raw = 'M\tsrc/foo.ts\nR100\told.ts\tnew.ts\nC50\tlib/a.ts\tlib/b.ts\nD\tgone.ts\n';
    const result = parseNameStatus(raw);
    expect(result).toEqual([
      { path: 'src/foo.ts', status: 'M' },
      { path: 'new.ts', status: 'R', oldPath: 'old.ts' },
      { path: 'lib/b.ts', status: 'C', oldPath: 'lib/a.ts' },
      { path: 'gone.ts', status: 'D' },
    ]);
  });
});
