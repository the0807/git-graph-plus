import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { LoginOffer, PipelinesData } from '../../../../../src/pipelines/types';
import { ready } from '../../../__tests__/pipelines-fixture';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';
import { pipelineStore } from '../../../lib/stores/pipelines.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import PipelinesView from '../PipelinesView.svelte';

const posted = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: Record<string, unknown> });
const of = (type: string) => posted().filter(m => m.type === type).map(m => m.payload);
const LOGIN: LoginOffer = {
  canSignIn: true, canRunInTerminal: true,
  cli: { name: 'gh', installed: true, install: 'brew install gh', login: 'gh auth login --hostname github.com' },
};

async function show(data: PipelinesData | null) {
  pipelineStore.data = data;
  const view = render(PipelinesView);
  await tick();
  const { container } = view;
  return {
    ...view,
    text: () => container.textContent!.replace(/\s+/g, ' '),
    rows: () => [...container.querySelectorAll<HTMLElement>('.run')],
    selected: () => container.querySelector('.run[aria-selected="true"]')?.getAttribute('data-run'),
    button: (name: string) => [...container.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent!.trim()) === name),
  };
}

describe('PipelinesView', () => {
  it('counts the time of a running pipeline in the list by the second', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-01-01T00:01:00Z') });
    try {
      const view = await show(ready([run(1, { state: 'running', startedAt: '2026-01-01T00:00:00Z', finishedAt: null })]));
      const time = () => view.container.querySelector('.run-when')!.textContent;
      expect(time()).toContain('1:00');
      vi.advanceTimersByTime(5000);
      await tick();
      expect(time()).toContain('1:05');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows refs with the badges the graph has', async () => {
    const { rows } = await show(ready([run(3, { ref: 'v1', refKind: 'tag' }), run(2), run(1, { ref: '!12', refKind: 'request' })]));
    const badges = rows().map(r => r.querySelector('.ref-badge')!);
    expect(badges.map(b => b.textContent!.trim())).toEqual(['v1', 'main', '!12']);
    expect(badges.map(b => b.classList.contains('badge-fixed'))).toEqual([true, false, false]);
  });

  it('gives the full date of a relative one on hover', async () => {
    const shown = run(1);
    const { container } = await show(ready([shown]));
    vi.useFakeTimers();
    try {
      await fireEvent.mouseEnter(container.querySelector('.run-when span:last-child')!);
      vi.advanceTimersByTime(1000);
      expect(document.querySelector('.vsg-tooltip')?.textContent).toBe(dateFormatStore.long(shown.startedAt));
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells the host while it is open, and waits for its first answer', async () => {
    const { container, unmount } = await show(null);
    expect(container.querySelector('.spinner')).not.toBeNull();
    unmount();
    expect(of('setPipelinesInView')).toEqual([{ inView: true }, { inView: false }]);
  });

  it('says why there is nothing to show', async () => {
    const none = { remotes: [], remote: null };
    const cases: Array<[PipelinesData, string]> = [
      [{ ...none, state: 'no-remote' }, 'has no remote'],
      [{ ...none, state: 'unsupported', host: 'code.example.com' }, 'code.example.com is neither'],
      [ready([]), 'No pipelines yet'],
      [ready([], { problem: { kind: 'offline' } }), 'Couldn\'t reach github.com'],
      [ready([], { problem: { kind: 'forbidden' } }), 'may not read'],
      [{ remotes: ['origin'], remote: 'origin', state: 'disconnected', forge: 'github', host: 'github.com', webUrl: 'https://github.com/o/r', login: LOGIN }, 'Connect to github.com'],
    ];
    for (const [data, text] of cases) {
      const view = await show(data);
      expect(view.text()).toContain(text);
      view.unmount();
    }
  });

  it('keeps the last list while the host is away, and can look again', async () => {
    const view = await show(ready([run(1)], { problem: { kind: 'rate-limited', until: Date.UTC(2026, 0, 1, 12) } }));
    expect(view.rows()).toHaveLength(1);
    expect(view.text()).toContain('takes no more requests');
    pipelineStore.data = ready([run(1)], { problem: { kind: 'offline' } });
    await tick();
    await fireEvent.click(view.button('Check again')!);
    expect(of('getPipelines')).toEqual([{}]);
  });

  it('shows the newest run first opened, and stays on it when others come in', async () => {
    const view = await show(ready([run(2), run(1)]));
    expect(view.selected()).toBe('2');
    pipelineStore.data = ready([run(3), run(2), run(1)]);
    await tick();
    expect(view.selected()).toBe('2');
    await fireEvent.click(view.rows()[2]);
    expect([view.selected(), pipelineStore.selectedRunId]).toEqual(['1', '1']);
    expect(of('getPipelineJobs').map(p => p.runId)).toEqual(['2', '1']);
  });

  it('moves through the list with the arrow keys', async () => {
    const view = await show(ready([run(2), run(1)]));
    expect(view.rows().map(r => r.tabIndex)).toEqual([0, -1]);
    view.rows()[0].focus();
    await fireEvent.keyDown(view.rows()[0], { key: 'ArrowDown' });
    expect([view.selected(), document.activeElement]).toEqual(['1', view.rows()[1]]);
    await fireEvent.keyDown(view.rows()[1], { key: 'ArrowDown' });
    expect(view.selected()).toBe('1');
  });

  it('filters the list, and says when nothing is left', async () => {
    const view = await show(ready([run(2, { state: 'failed' }), run(1)]));
    await fireEvent.input(view.container.querySelector('.search-input')!, { target: { value: '#1' } });
    expect(view.rows().map(r => r.dataset.run)).toEqual(['1']);
    await fireEvent.input(view.container.querySelector('.search-input')!, { target: { value: 'zzz' } });
    expect(view.text()).toContain('No matching pipelines');
  });

  it('asks for another remote, and for older pipelines', async () => {
    const view = await show(ready([run(1)], { remotes: ['origin', 'fork'], hasMore: true }));
    await fireEvent.click(view.button('Load older pipelines')!);
    expect(view.button('Load older pipelines')!.disabled).toBe(true);
    pipelineStore.data = ready([run(2), run(1)], { remotes: ['origin', 'fork'], hasMore: true });
    await tick();
    expect(view.button('Load older pipelines')!.disabled).toBe(false);
    await fireEvent.click([...view.container.querySelectorAll('.filter-btn')].at(-1)!);
    await fireEvent.click(view.button('fork')!);
    expect(of('getPipelines')).toEqual([{ more: true }, { remote: 'fork' }]);
  });

  it('loads older ones as the end of the list nears, as the graph does', async () => {
    const { container } = await show(ready([run(1)], { hasMore: true }));
    const scroll = () => fireEvent.scroll(container.querySelector('.list-pane')!);
    const show2 = async (change: Parameters<typeof ready>[1]) => { pipelineStore.data = ready([run(2), run(1)], change); await tick(); await scroll(); };
    uiStore.autoLoadHistory = false;
    await scroll();
    expect(of('getPipelines')).toEqual([]);
    uiStore.autoLoadHistory = true;
    await scroll();
    await scroll();
    expect(of('getPipelines')).toEqual([{ more: true }]);
    // Nothing older, a failure, or few requests to spend: not by itself.
    await show2({ hasMore: false });
    await show2({ hasMore: true, problem: { kind: 'offline' } });
    await show2({ hasMore: true, login: LOGIN });
    expect(of('getPipelines')).toHaveLength(1);
    await show2({ hasMore: true });
    expect(of('getPipelines')).toHaveLength(2);
  });

  it('does not load more for its own scrolling to an opened run, which that would push away', async () => {
    const { container } = await show(ready([run(2), run(1)], { hasMore: true }));
    const pane = container.querySelector('.list-pane')!;
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => { pane.scrollTop = 40; });
    pipelineStore.selectedRunId = '1';
    await tick();
    await fireEvent.scroll(pane);
    expect(of('getPipelines')).toEqual([]);
    await fireEvent.scroll(pane);
    expect(of('getPipelines')).toEqual([{ more: true }]);
  });

  it('still loads more after a click on a run that was in view', async () => {
    const { container, rows } = await show(ready([run(2), run(1)], { hasMore: true }));
    await fireEvent.click(rows()[1]);
    await fireEvent.scroll(container.querySelector('.list-pane')!);
    expect(of('getPipelines')).toEqual([{ more: true }]);
  });

  it('without a login says what is left out and how to sign in', async () => {
    const view = await show(ready([run(1)], { login: LOGIN }));
    expect(view.text()).toContain('Not signed in');
    await fireEvent.click(view.button('Sign in to GitHub')!);
    expect(of('connectPipelines')).toEqual([{ how: 'sign-in' }]);
  });

  it('shows the list or one run at a time where there is no room for both', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500);
    const view = await show(ready([run(2), run(1)]));
    expect([view.rows().length, view.container.querySelector('.pipeline-detail')]).toEqual([2, null]);
    await fireEvent.click(view.rows()[1]);
    expect([view.rows().length, view.container.querySelector('.pipeline-detail') !== null]).toEqual([0, true]);
    await fireEvent.click(view.button('Back to the list')!);
    expect(view.selected()).toBe('1');
  });
});
