import { describe, it, expect, beforeEach, vi } from 'vitest';
import { replyToLatest, settle, postFromHost } from '../../../__tests__/host-reply';
import { fireEvent, render, waitFor } from '@testing-library/svelte';
import StatsView from '../StatsView.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { waitUntil } from '../../../__tests__/wait-until';

async function deliverStats(byAuthor: Array<{ author: string; email: string; count: number }>, byWeekdayHour: Array<{ weekday: number; hour: number; count: number }> = []) {
  replyToLatest('getStats', 'statsData', { stats: { byAuthor, byWeekdayHour } });
  await settle();
}

beforeEach(() => {
  globalThis.__postedMessages = [];
});

describe('StatsView', () => {
  it('requests stats data on mount', () => {
    render(StatsView);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'getStats'
    );
    expect(req).toBeDefined();
  });

  it('shows spinner before data arrives', () => {
    const { container } = render(StatsView);
    expect(container.querySelector('.empty-state')).not.toBeNull();
    expect(container.querySelector('.spinner')).not.toBeNull();
  });

  it('renders author rows when data arrives', async () => {
    const { container } = render(StatsView);
    await deliverStats(
      [
        { author: 'Alice', email: 'a@x.com', count: 30 },
        { author: 'Bob', email: 'b@x.com', count: 10 },
      ],
      [{ weekday: 1, hour: 9, count: 5 }],
    );
    await waitFor(() => {
      expect(container.querySelectorAll('.author-row').length).toBe(2);
    });
    const text = container.textContent ?? '';
    expect(text).toContain('Alice');
    expect(text).toContain('Bob');
  });

  it('fades from one period to another it has, and not when that is read again', async () => {
    const animate = vi.spyOn(Element.prototype, 'animate');
    try {
      const { container } = render(StatsView);
      const alice = [{ author: 'Alice', email: 'a@x.com', count: 30 }];
      const pick = (n: number) => fireEvent.click(container.querySelectorAll('.stats-period button')[n]);
      const faded = () => animate.mock.contexts.filter(el => (el as Element).classList.contains('stats-sections')).length;
      await deliverStats(alice);
      await pick(0);
      await deliverStats(alice);
      expect(faded()).toBe(0);
      await pick(2);
      expect(faded()).toBe(1);
      await deliverStats(alice);
      expect(faded()).toBe(1);
    } finally {
      animate.mockRestore();
    }
  });

  it('says there are no commits instead of drawing empty charts', async () => {
    const { container } = render(StatsView);
    await deliverStats([]);
    expect(container.querySelector('.empty-state')!.textContent).toBe('No commits found');
    expect(container.querySelector('.stats-section')).toBeNull();
  });

  it('shows a tiny share as <1%, not 0%', async () => {
    const { container } = render(StatsView);
    await deliverStats([
      { author: 'Alice', email: 'a@x.com', count: 1159 },
      { author: 'Bob', email: 'b@x.com', count: 1 },
    ]);
    expect([...container.querySelectorAll('.author-percent')].map(e => e.textContent)).toEqual(['>99%', '<1%']);
  });

  it('asks for the avatars of the top 50 contributors only', async () => {
    const { container } = render(StatsView);
    const authors = Array.from({ length: 80 }, (_, i) => ({ author: `A${i}`, email: `top-n-${i}@x.com`, count: 100 - i }));
    await deliverStats(authors);
    await waitFor(() => expect(container.querySelectorAll('.author-row')).toHaveLength(80));
    await settle();
    const asked = globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: { emails: string[] } })
      .filter(m => m.type === 'getAvatars')
      .flatMap(m => m.payload!.emails)
      .filter(e => e.startsWith('top-n-'));
    expect(asked).toHaveLength(50);
    expect(asked).toContain('top-n-49@x.com');
    expect(asked).not.toContain('top-n-50@x.com');
    expect(container.querySelectorAll('img.author-avatar')).toHaveLength(50);
  });

  it('renders the 7×24 heatmap grid (7 rows + 1 header row, 24 cells per row)', async () => {
    const { container } = render(StatsView);
    await deliverStats([{ author: 'A', email: 'a@x.com', count: 1 }], [{ weekday: 0, hour: 0, count: 1 }]);
    await waitFor(() => {
      expect(container.querySelectorAll('.heatmap-row').length).toBe(7);
    });
    const firstRow = container.querySelector('.heatmap-row')!;
    expect(firstRow.querySelectorAll('.heatmap-cell').length).toBe(24);
  });

  it('renders the 5-step legend', async () => {
    const { container } = render(StatsView);
    await deliverStats([{ author: 'A', email: 'a@x.com', count: 1 }]);
    await waitUntil(() => container.querySelector('.heatmap-legend'));
    expect(container.querySelectorAll('.heatmap-legend-cell').length).toBe(5);
  });

  it('repoChanged clears stale stats and requests fresh data', async () => {
    const { container } = render(StatsView);
    await deliverStats([{ author: 'Old Repo', email: 'old@example.com', count: 3 }]);
    await waitFor(() => {
      expect(container.textContent).toContain('Old Repo');
    });
    globalThis.__postedMessages = [];

    postFromHost('repoChanged', { what: 'repo' });

    await waitFor(() => {
      expect(container.querySelector('.spinner')).not.toBeNull();
      expect(container.textContent).not.toContain('Old Repo');
      expect(globalThis.__postedMessages.some(
        (m) => (m.data as { type?: string }).type === 'getStats'
      )).toBe(true);
    });
  });

  it('a ref change reloads in the background, keeping the numbers up, and coalesces while one runs', async () => {
    const { container } = render(StatsView);
    await deliverStats([{ author: 'Before', email: 'b@example.com', count: 3 }]);
    await waitFor(() => expect(container.textContent).toContain('Before'));
    globalThis.__postedMessages = [];
    const refs = () => postFromHost('repoChanged', { what: 'refs' });
    const asked = () => globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === 'getStats').length;
    refs();
    refs();
    refs();
    expect(asked()).toBe(1);
    expect(container.textContent).toContain('Before');
    expect(container.querySelector('.spinner')).toBeNull();
    await deliverStats([{ author: 'Middle', email: 'm@example.com', count: 4 }]);
    // The changes that came during the reload are read once more.
    expect(asked()).toBe(2);
    await deliverStats([{ author: 'After', email: 'a@example.com', count: 5 }]);
    await waitFor(() => expect(container.textContent).toContain('After'));
    expect(asked()).toBe(2);
  });

  it('opened again, shows the last numbers at once and reads them anew', async () => {
    const first = render(StatsView);
    await deliverStats([{ author: 'Before', email: 'b@example.com', count: 3 }]);
    first.unmount();
    globalThis.__postedMessages = [];

    const { container } = render(StatsView);
    expect(container.textContent).toContain('Before');
    expect(container.querySelector('.spinner')).toBeNull();
    await deliverStats([{ author: 'After', email: 'a@example.com', count: 5 }]);
    expect(container.textContent).toContain('After');
    expect(container.textContent).not.toContain('Before');
  });

  it('reads the picked period, and shows one read before at once', async () => {
    const { container } = render(StatsView);
    const asked = () => globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: { period?: string } })
      .filter(m => m.type === 'getStats').map(m => m.payload!.period);
    const pick = (label: string) =>
      fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('.stats-period button')].find(b => b.textContent!.trim() === label)!);
    await deliverStats([{ author: 'Everyone', email: 'e@example.com', count: 9 }]);

    await pick('Past year');
    // Another period's numbers must not stand under this one's name.
    expect(container.textContent).not.toContain('Everyone');
    expect(container.querySelector('.spinner')).not.toBeNull();
    await deliverStats([{ author: 'Recent', email: 'r@example.com', count: 2 }]);
    expect(container.textContent).toContain('Recent');

    await pick('All time');
    expect(container.textContent).toContain('Everyone');
    expect(container.querySelector('.spinner')).toBeNull();
    expect(asked()).toEqual(['all', 'year', 'all']);
  });

  it('keeps the period buttons when the period has no commits', async () => {
    const { container } = render(StatsView);
    await deliverStats([]);
    expect(container.querySelector('.empty-state')).not.toBeNull();
    expect(container.querySelectorAll('.stats-period button')).toHaveLength(3);
  });

  it('an operation starting or ending does not walk history again', async () => {
    render(StatsView);
    await deliverStats([{ author: 'Kept', email: 'k@example.com', count: 3 }]);
    globalThis.__postedMessages = [];
    postFromHost('repoChanged', { what: 'operation' });
    await settle();
    expect(globalThis.__postedMessages).toEqual([]);
  });

  it('a working-tree change (a save) keeps the stats instead of walking history again', async () => {
    const { container } = render(StatsView);
    await deliverStats([{ author: 'Kept', email: 'k@example.com', count: 3 }]);
    await waitFor(() => expect(container.textContent).toContain('Kept'));
    globalThis.__postedMessages = [];
    postFromHost('repoChanged', { what: 'status' });
    await settle();
    expect(globalThis.__postedMessages).toEqual([]);
    expect(container.textContent).toContain('Kept');
  });
});

describe('StatsView localization and layout', () => {
  it('names weekdays in the UI language, Sunday first', async () => {
    i18n.setLocale('ko');
    const { container } = render(StatsView);
    await deliverStats([{ author: 'A', email: 'a@x.com', count: 1 }], [{ weekday: 0, hour: 0, count: 1 }]);
    await waitUntil(() => container.querySelector('.heatmap-row'));
    const labels = [...container.querySelectorAll('.heatmap-row .heatmap-label')].map(e => e.textContent);
    expect(labels).toEqual(['일', '월', '화', '수', '목', '금', '토']);
  });

  it('uses translated, grouped totals and states what is counted', async () => {
    i18n.setLocale('ko');
    const { container } = render(StatsView);
    await deliverStats([{ author: 'A', email: 'a@x.com', count: 1234 }]);
    await waitUntil(() => container.querySelector('.stats-subtitle'));
    const subtitles = [...container.querySelectorAll('.stats-subtitle')].map(e => e.textContent);
    expect(subtitles[0]).toBe('Commit 1,234개');
    expect(subtitles[1]).toBe('모든 브랜치 · merge 제외');
    expect(container.textContent).toContain('요일·시간별 Commit (총 1,234개)');
  });

  it('keeps every third hour label for narrow panels', async () => {
    const { container } = render(StatsView);
    await deliverStats([{ author: 'A', email: 'a@x.com', count: 1 }], [{ weekday: 1, hour: 9, count: 1 }]);
    await waitUntil(() => container.querySelector('.heatmap-cell'));
    // Every third hour label stays; the rest can hide in narrow panels.
    const hours = [...container.querySelectorAll('.heatmap-header .heatmap-hour')];
    expect(hours).toHaveLength(24);
    expect(hours.filter(h => !h.classList.contains('minor')).map(h => h.textContent))
      .toEqual(['00', '03', '06', '09', '12', '15', '18', '21']);
  });
});

describe('StatsView when the statistics can\'t be read', () => {
  it('says so instead of spinning', async () => {
    const { container } = render(StatsView);
    replyToLatest('getStats', 'statsData', { stats: null });
    await settle();
    await waitFor(() => expect(container.textContent).toContain('Couldn\'t load this'));
    expect(container.querySelector('.spinner')).toBeNull();
  });

  it('shows the first 500 contributors until "Show all"', async () => {
    const { container } = render(StatsView);
    await deliverStats(Array.from({ length: 520 }, (_, i) => ({ author: `A${i}`, email: `a${i}@x.com`, count: 600 - i })));
    expect(container.querySelectorAll('.author-row')).toHaveLength(500);
    const all = container.querySelector<HTMLButtonElement>('.load-more-btn')!;
    expect(all.textContent).toContain('520');
    all.click();
    await waitFor(() => expect(container.querySelectorAll('.author-row')).toHaveLength(520));
    expect(container.querySelector('.load-more-btn')).toBeNull();
  });
});
