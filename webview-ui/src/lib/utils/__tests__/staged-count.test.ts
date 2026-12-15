import { describe, it, expect } from 'vitest';
import { watchStagedCount } from '../staged-count';

function send(type: string, payload?: unknown) {
  window.dispatchEvent(new MessageEvent('message', { data: { type, payload } }));
}

function postedTypes(): string[] {
  return globalThis.__postedMessages.map(m => (m.data as { type: string }).type);
}

describe('watchStagedCount', () => {
  it('requests the uncommitted diff and reports the staged file count', () => {
    const counts: number[] = [];
    const before = postedTypes().length;
    const stop = watchStagedCount(n => counts.push(n));
    expect(postedTypes().slice(before)).toEqual(['getUncommittedDiff']);
    send('uncommittedDiffData', { staged: [{}, {}], unstaged: [] });
    expect(counts).toEqual([2]);
    stop();
  });

  it('asks again after repoChanged and stops when told to', () => {
    const counts: number[] = [];
    const stop = watchStagedCount(n => counts.push(n));
    const before = postedTypes().length;
    send('repoChanged');
    expect(postedTypes().slice(before)).toEqual(['getUncommittedDiff']);
    stop();
    send('uncommittedDiffData', { staged: [{}] });
    expect(counts).toEqual([]);
  });
});
