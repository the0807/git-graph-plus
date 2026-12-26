import { describe, expect, it } from 'vitest';
import { tagClash, tagCommit } from '../../__tests__/tag-clash-fixture';
import { tagChoices } from '../tag-clash';

describe('tagChoices', () => {
  it('has one per remote, and says which side is newer as far as that is known', () => {
    const { local, remotes: [origin] } = tagClash('v1', 'origin');
    const cases = [
      tagCommit('later', 3), { ...tagCommit('earlier', 1), date: '2025-01-01T00:00:00Z' }, { ...tagCommit('same time', 1) }, { ...tagCommit('no date', 1), date: '' }, null, local.commit,
    ];
    const choices = tagChoices([{ name: 'v1', local, remotes: cases.map((commit, i) => ({ ...origin, remote: `r${i}`, commit })) }]);
    expect(choices.map(c => [c.remote, c.newer, c.sameCommit])).toEqual([
      ['r0', 'remote', false], ['r1', 'local', false], ['r2', null, false], ['r3', null, false], ['r4', null, false], ['r5', null, true],
    ]);
  });
});
