import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import CommitRangeList from '../CommitRangeList.svelte';
import type { CommitRange } from '../../../lib/types';
import { postFromHost } from '../../../__tests__/host-reply';

function requests() {
  return globalThis.__postedMessages.map(m => m.data as { type: string; payload: { range: CommitRange; requestId: string } })
    .filter(m => m.type === 'getCommitRange');
}

async function reply(requestId: string, subjects: string[], total = subjects.length, failed?: boolean) {
  const who = { name: 'A', email: 'a@x', date: '2026-01-01T00:00:00Z' };
  const commits = subjects.map((subject, i) => ({
    hash: `${i}`.repeat(8), abbreviatedHash: `${i}`.repeat(7), subject, body: '', parents: ['p'], refs: [], author: who, committer: who,
  }));
  postFromHost('commitRangeData', { requestId, commits, total, failed });
  await tick();
}

const between: CommitRange = { kind: 'between', from: 'HEAD', to: 'topic' };

describe('CommitRangeList', () => {
  it('asks for the range, then lists it under its label with a count of the rest', async () => {
    const onLoad = vi.fn();
    const { container } = render(CommitRangeList, { range: between, label: 'Commits to merge', emptyText: 'None', onLoad });
    expect(container.querySelector('.spinner')).not.toBeNull();
    const [req] = requests();
    expect(req.payload.range).toEqual(between);

    await reply(req.payload.requestId, ['second', 'first'], 5);
    expect(container.textContent).toContain('Commits to merge');
    expect(Array.from(container.querySelectorAll('.commit-list-subject')).map(e => e.textContent)).toEqual(['second', 'first']);
    expect(container.textContent).toContain('and 3 more commits');
    expect(onLoad).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ subject: 'first' })]));
  });

  it('shows the spinner only after a moment, and fades the list in', async () => {
    const { container } = render(CommitRangeList, { range: between, label: 'L', emptyText: 'None' });
    expect(container.querySelector('.spinner')!.closest('.motion-wait')).not.toBeNull();
    await reply(requests().at(-1)!.payload.requestId, ['one']);
    expect(container.querySelector('.modal-list.motion-content')).not.toBeNull();
  });

  it('shows the empty text only when given one', async () => {
    const withText = render(CommitRangeList, { range: between, label: 'L', emptyText: 'Nothing to merge' });
    await reply(requests().at(-1)!.payload.requestId, []);
    expect(withText.container.textContent).toContain('Nothing to merge');
    withText.unmount();

    const without = render(CommitRangeList, { range: between, label: 'L' });
    await reply(requests().at(-1)!.payload.requestId, []);
    expect(without.container.textContent?.trim()).toBe('');
  });

  it('asks again when the range changes, and ignores the answer to the old one', async () => {
    const { container, rerender } = render(CommitRangeList, { range: between, label: 'L' });
    const first = requests().at(-1)!.payload.requestId;
    await rerender({ range: { kind: 'notOnRemote', remote: 'fork', to: 'HEAD' }, label: 'L' });
    await tick();
    const second = requests().at(-1)!;
    expect(second.payload.range).toEqual({ kind: 'notOnRemote', remote: 'fork', to: 'HEAD' });
    await reply(first, ['stale']);
    expect(container.textContent).not.toContain('stale');
    await reply(second.payload.requestId, ['fresh']);
    expect(container.textContent).toContain('fresh');
  });

  it('says the list is unavailable when git failed, rather than that the range is empty', async () => {
    const onLoad = vi.fn();
    const { container } = render(CommitRangeList, { range: between, label: 'L', emptyText: 'Nothing to push', onLoad });
    await reply(requests().at(-1)!.payload.requestId, [], 0, true);
    expect(container.textContent).not.toContain('Nothing to push');
    expect(container.textContent).toContain("Couldn't read the commit list");
    expect(container.querySelector('.spinner')).toBeNull();
    expect(onLoad).toHaveBeenCalledWith(null);
  });

  it('keeps the modal waiting for the first list, and later takes no room for loading unless it takes long', async () => {
    vi.useFakeTimers();
    const wait = () => container.querySelector('.motion-wait .spinner');
    const { container, rerender } = render(CommitRangeList, { range: between, label: 'L' });
    expect(wait()).not.toBeNull();
    await reply(requests().at(-1)!.payload.requestId, []);
    await rerender({ range: { ...between, to: 'other' } });
    expect(container.querySelector('.spinner')).toBeNull();
    vi.advanceTimersByTime(200);
    await tick();
    expect(container.querySelector('.spinner')).not.toBeNull();
    vi.useRealTimers();
  });

  it('keeps the list while the next one is read, for a moment', async () => {
    vi.useFakeTimers();
    const { container, rerender } = render(CommitRangeList, { range: between, label: 'L' });
    await reply(requests().at(-1)!.payload.requestId, ['old']);
    await rerender({ range: { ...between, to: 'other' } });
    expect(container.textContent).toContain('old');
    await reply(requests().at(-1)!.payload.requestId, ['new']);
    expect(container.textContent).toContain('new');
    expect(container.textContent).not.toContain('old');

    await rerender({ range: { ...between, to: 'third' } });
    vi.advanceTimersByTime(200);
    await tick();
    expect(container.textContent).not.toContain('new');
    expect(container.querySelector('.spinner')).not.toBeNull();
    vi.useRealTimers();
  });

  it('takes no room at first either when the range comes later', async () => {
    const { container, rerender } = render(CommitRangeList, { range: null as CommitRange | null, label: 'L' });
    await rerender({ range: between });
    expect(container.querySelector('.spinner')).toBeNull();
  });

  it('lists nothing and asks nothing without a range', () => {
    const before = requests().length;
    const { container } = render(CommitRangeList, { range: null, label: 'L' });
    expect(requests()).toHaveLength(before);
    expect(container.textContent?.trim()).toBe('');
  });
});
