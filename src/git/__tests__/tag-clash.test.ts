import { describe, expect, it } from 'vitest';
import { readTagClashes } from '../tag-clash';

const CLASH = ' ! [rejected]        nightly    -> nightly  (would clobber existing tag)';

describe('readTagClashes', () => {
  it('tells a fetch that only left tags alone from one that failed', () => {
    const cases: Array<[string[], string[], boolean]> = [
      [['From /srv/r', '   1..2  main -> origin/main', CLASH], ['nightly'], true],
      // One after another, and with fetch.parallel.
      [[CLASH, 'error: could not fetch origin', CLASH, 'error: could not fetch two'], ['nightly'], true],
      [[CLASH, "could not fetch 'origin' (exit code: 1)"], ['nightly'], true],
      [[CLASH, 'fatal: early EOF'], ['nightly'], false],
      [[CLASH, ' ! [rejected]        main -> origin/main  (non-fast-forward)'], ['nightly'], false],
      [[CLASH, 'error: could not fetch origin', 'Connection closed', 'error: could not fetch two'], ['nightly'], false],
      [['fatal: no such remote'], [], false],
      [[], [], false],
    ];
    for (const [lines, tags, onlyClashes] of cases) {
      expect(readTagClashes(lines.join('\n')), lines.join(' | ')).toEqual({ tags, onlyClashes });
    }
  });
});
