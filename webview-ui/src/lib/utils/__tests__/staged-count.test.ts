import { describe, it, expect } from 'vitest';
import { watchStagedCount } from '../staged-count';
import { postFromHost } from '../../../__tests__/host-reply';

const file = (path: string) => ({ path, status: 'M' as const });

function postedTypes(): string[] {
  return globalThis.__postedMessages.map(m => (m.data as { type: string }).type);
}

describe('watchStagedCount', () => {
  it('requests the uncommitted diff and reports the staged file count', () => {
    const counts: number[] = [];
    const before = postedTypes().length;
    const stop = watchStagedCount(n => counts.push(n));
    expect(postedTypes().slice(before)).toEqual(['getUncommittedDiff']);
    postFromHost('uncommittedDiffData', { staged: [file('a'), file('b')], unstaged: [] });
    expect(counts).toEqual([2]);
    stop();
  });

  it('asks again after repoChanged and stops when told to', () => {
    const counts: number[] = [];
    const stop = watchStagedCount(n => counts.push(n));
    const before = postedTypes().length;
    postFromHost('repoChanged', { what: 'repo' });
    expect(postedTypes().slice(before)).toEqual(['getUncommittedDiff']);
    stop();
    postFromHost('uncommittedDiffData', { staged: [file('a')], unstaged: [] });
    expect(counts).toEqual([]);
  });
});
