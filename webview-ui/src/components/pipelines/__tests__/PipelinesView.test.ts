import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { LoginOffer, PipelineJob, PipelinesData } from '../../../../../src/pipelines/types';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
import { ready } from '../../../__tests__/pipelines-fixture';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';
import { pipelineStore } from '../../../lib/stores/pipelines.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { uiPrefs } from '../../../lib/stores/uiPrefs.svelte';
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
    expect(badges.map(b => b.querySelector('.codicon')?.className.match(/codicon-([\w-]+)/)![1] ?? null)).toEqual(['tag', 'cloud', 'git-pull-request']);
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
    await fireEvent.click(view.button('Check Again')!);
    expect(of('getPipelines')).toEqual([{}]);
  });

  it('offers to sign in where the forge wants a rest without a login, also before any run is here', async () => {
    const problem = { kind: 'rate-limited', until: Date.UTC(2026, 0, 1, 12) } as const;
    for (const runs of [[run(1)], []]) {
      const view = await show(ready(runs, { problem, login: LOGIN }));
      await fireEvent.click(view.button('Sign in to GitHub')!);
      expect(of('connectPipelines').at(-1)).toEqual({ how: 'sign-in' });
      expect(view.button('Check Again')).toBeDefined();
      pipelineStore.data = ready(runs, { problem });
      await tick();
      expect(view.button('Sign in to GitHub')).toBeUndefined();
      view.unmount();
    }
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

  it('folds the list away, and stays so', async () => {
    const data = ready([run(2), run(1)]);
    let view = await show(data);
    const list = () => [!view.container.querySelector<HTMLElement>('.list-side')!.hidden, view.container.querySelector('[role="separator"][aria-label="Resize the list"]') !== null];
    expect(list()).toEqual([true, true]);
    // All that is about the list goes with it.
    expect(['.list-pane', '.search-bar'].map(s => view.container.querySelector(s)!.closest('.list-side') !== null)).toEqual([true, true]);
    await fireEvent.click(view.button('Hide the list')!);
    expect([list(), view.container.querySelector('.pipeline-detail') !== null]).toEqual([[false, false], true]);
    view.unmount();
    view = await show(data);
    expect(list()).toEqual([false, false]);
    await fireEvent.click(view.button('Show the list')!);
    expect(list()).toEqual([true, true]);
    expect(of('setUiPref')).toEqual([{ pipelineListFolded: true }, { pipelineListFolded: false }]);
  });

  it('leaves a column with the button where the list was', async () => {
    uiPrefs.set({ pipelineListFolded: true });
    const { container } = await show(ready([run(1)]));
    const button = container.querySelector('.list-rail button')!;
    expect(button.getAttribute('aria-label')).toBe('Show the list');
    expect(container.querySelector('.pipeline-detail .list-btn')).toBeNull();
    await fireEvent.click(button);
    expect(container.querySelector('.list-rail')).toBeNull();
  });

  it('has the state of each run in that column, to go from one to another', async () => {
    uiPrefs.set({ pipelineListFolded: true });
    const { container } = await show(ready([run(3, { state: 'failed', ref: 'dev', title: 'break it' }), run(2), run(1)]));
    const rail = () => [...container.querySelectorAll<HTMLElement>('.list-rail [role="option"]')];
    const picked = () => rail().filter(r => r.getAttribute('aria-selected') === 'true').map(r => r.dataset.run);
    expect(rail().map(r => r.querySelector('.codicon')!.classList.contains('failed'))).toEqual([true, false, false]);
    expect(rail().map(r => [...r.querySelectorAll('.run-age')].map(l => l.textContent))).toEqual([3, 2, 1].map(n => [dateFormatStore.relative(run(n).startedAt)]));
    expect(rail()[0].getAttribute('aria-label')).toMatch(/^CI #3 · dev\nbreak it\nFailed · /);
    expect(picked()).toEqual(['3']);
    await fireEvent.click(rail()[1]);
    expect(picked()).toEqual(['2']);
    expect(container.querySelector('.pipeline-detail')!.textContent).toContain('#2');
    await fireEvent.keyDown(rail()[1], { key: 'ArrowDown' });
    expect([picked(), document.activeElement]).toEqual([['1'], rail()[2]]);
    // The filter still counts, and folding took nothing back.
    await fireEvent.input(container.querySelector('.search-input')!, { target: { value: '#1' } });
    expect(rail().map(r => r.dataset.run)).toEqual(['1']);
    expect(container.querySelector('.list-rail')).not.toBeNull();
  });

  it('loads older runs from that column too', async () => {
    uiPrefs.set({ pipelineListFolded: true });
    uiStore.autoLoadHistory = true;
    const { container } = await show(ready([run(1)], { hasMore: true }));
    await fireEvent.scroll(container.querySelector('.list-rail .list-pane')!);
    expect(of('getPipelines')).toEqual([{ more: true }]);
  });

  it('keeps the focus on the button that folds, and brings back, the list', async () => {
    const view = await show(ready([run(2), run(1)]));
    for (const [pressed, next] of [['Hide the list', 'Show the list'], ['Show the list', 'Hide the list']]) {
      await fireEvent.click(view.button(pressed)!);
      expect(document.activeElement).toBe(view.button(next));
    }
  });

  it('brings the run opened meanwhile into view with the list', async () => {
    const view = await show(ready([run(2), run(1)]));
    await fireEvent.click(view.button('Hide the list')!);
    pipelineStore.selectedRunId = '1';
    await tick();
    const shown = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    await fireEvent.click(view.button('Show the list')!);
    expect(shown.mock.contexts).toEqual([view.rows()[1]]);
  });

  it('leaves the remotes to pick from when there is no run to show', async () => {
    uiPrefs.set({ pipelineListFolded: true });
    const view = await show(ready([], { remotes: ['origin', 'fork'] }));
    expect(view.container.querySelector('.search-bar')).not.toBeNull();
    // Nothing to make room for.
    expect(view.button('Hide the list')).toBeUndefined();
  });

  it('filters the list, and says when nothing is left', async () => {
    const view = await show(ready([run(2, { state: 'failed' }), run(1)]));
    await fireEvent.input(view.container.querySelector('.search-input')!, { target: { value: '#1' } });
    expect(view.rows().map(r => r.dataset.run)).toEqual(['1']);
    await fireEvent.input(view.container.querySelector('.search-input')!, { target: { value: 'zzz' } });
    expect(view.text()).toContain('No matching pipelines');
  });

  it('filters by branches and tags, and by pull requests', async () => {
    const view = await show(ready([run(5, { ref: 'ann:main', refKind: 'request' }), run(4, { ref: 'dev', refKind: 'request' }), run(3, { ref: 'v1', refKind: 'tag' }), run(2, { ref: 'dev' }), run(1)]));
    const options = () => [...view.container.querySelectorAll<HTMLElement>('.dd-item')];
    const texts = () => options().map(o => o.textContent!.trim());
    const pick = async (menu: string, text: string) => {
      await fireEvent.click(view.button(menu)!);
      await fireEvent.click(options().find(o => o.textContent!.trim() === text)!);
      return view.rows().map(r => r.dataset.run);
    };
    await fireEvent.click(view.button('Branch/Tag')!);
    expect(texts()).toEqual(['All', 'dev', 'main', 'v1']);
    await fireEvent.click(view.button('Branch/Tag')!);
    await fireEvent.click(view.button('PR')!);
    expect(texts()).toEqual(['All', 'Only PRs', 'Hide PRs']);
    await fireEvent.click(view.button('PR')!);
    expect(await pick('Branch/Tag', 'dev')).toEqual(['4', '2']);
    // The menu stays open for another one.
    await fireEvent.click(options().find(o => o.textContent!.trim() === 'v1')!);
    expect(view.rows().map(r => r.dataset.run)).toEqual(['4', '3', '2']);
    expect([...view.container.querySelectorAll('.filter-count')].map(c => c.textContent)).toEqual(['2']);
    await fireEvent.click(options().find(o => o.textContent!.trim() === 'v1')!);
    await fireEvent.click(view.button('Branch/Tag 1')!);
    expect(await pick('PR', 'Only PRs')).toEqual(['4']);
    // The other menu's "all" leaves this one's choice.
    expect(await pick('Branch/Tag 1', 'All')).toEqual(['5', '4']);
    expect(await pick('Only PRs', 'All')).toHaveLength(5);
  });

  it('keeps pull requests hidden until the user shows them again', async () => {
    const data = ready([run(3, { ref: 'ann:main', refKind: 'request' }), run(2, { ref: 'dev' }), run(1)]);
    let view = await show(data);
    const pick = async (menu: string, text: string) => {
      await fireEvent.click(view.button(menu)!);
      await fireEvent.click([...view.container.querySelectorAll<HTMLElement>('.dd-item')].find(o => o.textContent!.trim() === text)!);
      return view.rows().map(r => r.dataset.run);
    };
    const reopen = async () => { view.unmount(); view = await show(data); return view.rows().map(r => r.dataset.run); };
    await pick('PR', 'Hide PRs');
    expect(await reopen()).toEqual(['2', '1']);
    expect(await pick('Branch/Tag', 'dev')).toEqual(['2']);
    await fireEvent.click(view.button('Branch/Tag 1')!);
    expect(await pick('Branch/Tag 1', 'All')).toEqual(['2', '1']);
    expect(of('setUiPref')).toEqual([{ hidePipelineRequests: true }]);
    await pick('Hide PRs', 'All');
    expect(await reopen()).toEqual(['3', '2', '1']);
  });

  it('says that more are coming while only the very latest are here', async () => {
    const view = await show(ready([run(9)], { coveredFrom: '2026-01-01T00:00:00Z' }));
    expect(view.button('Looking for more...')!.disabled).toBe(true);
    await fireEvent.input(view.container.querySelector('.search-input')!, { target: { value: 'zzz' } });
    expect(view.text()).not.toContain('No matching pipelines');
    pipelineStore.data = ready([run(9), run(8)]);
    await tick();
    expect(view.button('Looking for more...')).toBeUndefined();
    expect(view.text()).toContain('No matching pipelines');
  });

  it('looks for what the filters want among all pipelines, with those here shown at once', async () => {
    branchStore.branches = [{ name: 'origin/old', remote: 'origin', current: false, ahead: 0, behind: 0, hash: 'a' }, { name: 'fork/x', remote: 'fork', current: false, ahead: 0, behind: 0, hash: 'a' }];
    const view = await show(ready([run(9, { ref: 'dev' }), run(8)], { hasMore: true }));
    const ids = () => view.rows().map(r => r.dataset.run);
    const option = (text: string) => [...view.container.querySelectorAll<HTMLElement>('.dd-item')].find(o => o.textContent!.trim() === text);
    await fireEvent.click(view.button('Branch/Tag')!);
    expect([option('old') !== undefined, option('x')]).toEqual([true, undefined]);
    await fireEvent.click(option('dev')!);
    await fireEvent.click(option('old')!);
    expect([ids(), view.button('Looking for more...')?.disabled]).toEqual([['9'], true]);
    // Both picks are one request.
    await vi.waitFor(() => expect(of('findPipelines')).toEqual([expect.objectContaining({ remote: 'origin', more: false, filter: { text: '', refs: ['dev', 'old'], requestsOnly: false, states: [] } })]));
    replyToLatest('findPipelines', 'foundPipelines', { runs: [run(9, { ref: 'dev' }), run(3, { ref: 'old' })], hasMore: true });
    await settle();
    expect(ids()).toEqual(['9', '3']);
    await fireEvent.click(view.rows()[1]);
    await fireEvent.click(view.button('Load older pipelines')!);
    expect(of('findPipelines').at(-1)).toMatchObject({ more: true });
    replyToLatest('findPipelines', 'foundPipelines', { runs: [], hasMore: false, failed: { kind: 'offline' } });
    await settle();
    // What was found stays, and it can be tried again.
    expect([ids(), view.container.querySelector('.search-problem') !== null, view.button('Load older pipelines')!.disabled]).toEqual([['9', '3'], true, false]);
    // The list has newer news of one found.
    pipelineStore.data = ready([run(9, { ref: 'dev' }), run(8), run(3, { ref: 'old', state: 'failed' })], { hasMore: true });
    await tick();
    pipelineStore.data = ready([run(9, { ref: 'dev' }), run(8)], { hasMore: true });
    await tick();
    expect(view.container.querySelector('.detail-header .state')!.textContent).toBe('Failed');
    // Without the filter it is still open.
    await fireEvent.click(view.button('Branch/Tag 2')!);
    await fireEvent.click(view.button('Branch/Tag 2')!);
    await fireEvent.click(option('All')!);
    expect([ids(), view.container.querySelector('.detail-header')!.textContent!.includes('#3')]).toEqual([['9', '8'], true]);
  });

  it('is as it was left when another view was shown meanwhile, without asking again', async () => {
    const data = ready([run(9), run(8, { state: 'failed' })], { hasMore: true });
    const job = (id: string): PipelineJob => ({ id, name: `job ${id}`, stage: null, state: 'passed', allowFailure: false, queuedAt: null, startedAt: null, finishedAt: null, url: '', steps: [] });
    const answerJobs = async () => {
      replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [job('a'), job('b')] });
      await settle();
    };
    const shown = (view: Awaited<ReturnType<typeof show>>) => [
      view.rows().map(r => r.dataset.run), view.selected(), view.container.querySelector('.job[aria-pressed="true"] .name')?.textContent, view.container.querySelector('.dd-item'),
    ];
    const first = await show(data);
    await fireEvent.input(first.container.querySelector('.search-input')!, { target: { value: 'fix' } });
    pipelineStore.filter.toggleState('failed');
    await vi.waitFor(() => expect(of('findPipelines')).toHaveLength(1));
    // Left while it looks: the answer counts all the same.
    first.unmount();
    replyToLatest('findPipelines', 'foundPipelines', { runs: [run(3, { state: 'failed', title: 'fix a' }), run(2, { state: 'failed', title: 'fix b' })], hasMore: false });
    await settle();
    const second = await show(data);
    await fireEvent.click(second.rows()[1]);
    await answerJobs();
    await fireEvent.click(second.container.querySelectorAll('.job')[1]);
    await fireEvent.click(second.button('Branch/Tag')!);
    second.unmount();
    const third = await show(data);
    await answerJobs();
    expect(shown(third)).toEqual([['3', '2'], '2', 'job b', null]);
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(of('findPipelines')).toHaveLength(1);
  });

  it('stays with the run whose job was picked when a newer one comes in meanwhile', async () => {
    const first = await show(ready([run(1)]));
    replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [{ id: 'a', name: 'a', stage: null, state: 'passed', allowFailure: false, queuedAt: null, startedAt: null, finishedAt: null, url: '', steps: [] }] });
    await settle();
    await fireEvent.click(first.container.querySelector('.job')!);
    first.unmount();
    expect((await show(ready([run(2), run(1)]))).selected()).toBe('1');
  });

  it('calls pull requests what the forge does', async () => {
    const view = await show(ready([run(1, { ref: '!12', refKind: 'request' })], { forge: 'gitlab' }));
    expect([view.button('MR') !== undefined, view.button('PR')]).toEqual([true, undefined]);
    // Also without any so far: older ones can be looked for.
    pipelineStore.data = ready([run(1)]);
    await tick();
    expect(view.button('PR')).toBeDefined();
  });

  it('names the remote before the other filters, also when it is the only one', async () => {
    const view = await show(ready([run(1)]));
    expect([...view.container.querySelectorAll('.filter-btn')].map(b => b.textContent!.trim())).toEqual(['origin', 'Branch/Tag', 'PR', 'Status']);
  });

  it('looks for a text among all pipelines, but not without a login', async () => {
    const login = { canSignIn: true, cli: { name: 'gh', installed: false, install: null, login: '' }, canRunInTerminal: true } as const;
    const type = async (view: Awaited<ReturnType<typeof show>>, value: string) => { await fireEvent.input(view.container.querySelector('.search-input')!, { target: { value } }); };
    vi.useFakeTimers();
    try {
      const signedOut = render(PipelinesView);
      pipelineStore.data = ready([run(9)], { hasMore: true, login });
      await tick();
      await fireEvent.input(signedOut.container.querySelector('.search-input')!, { target: { value: 'login' } });
      await vi.advanceTimersByTimeAsync(1000);
      expect(of('findPipelines')).toEqual([]);
      signedOut.unmount();
    } finally {
      vi.useRealTimers();
    }
    const view = await show(ready([run(9)], { hasMore: true }));
    await type(view, 'login');
    await vi.waitFor(() => expect(of('findPipelines')).toEqual([expect.objectContaining({ filter: { text: 'login', refs: [], requestsOnly: false, states: [] } })]));
    replyToLatest('findPipelines', 'foundPipelines', { runs: [run(3, { title: 'Fix login' })], hasMore: false });
    await settle();
    expect(view.rows().map(r => r.dataset.run)).toEqual(['3']);
  });

  it('asks for another remote, and for older pipelines', async () => {
    const view = await show(ready([run(1)], { remotes: ['origin', 'fork'], hasMore: true }));
    await fireEvent.click(view.button('Load older pipelines')!);
    expect(view.button('Load older pipelines')!.disabled).toBe(true);
    pipelineStore.data = ready([run(2), run(1)], { remotes: ['origin', 'fork'], hasMore: true });
    await tick();
    expect(view.button('Load older pipelines')!.disabled).toBe(false);
    await fireEvent.click(view.container.querySelector('.filter-btn')!);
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
    const listShown = () => !view.container.querySelector<HTMLElement>('.list-side')!.hidden;
    expect([listShown(), view.container.querySelector('.pipeline-detail')]).toEqual([true, null]);
    await fireEvent.click(view.rows()[1]);
    expect([listShown(), view.container.querySelector('.pipeline-detail') !== null]).toEqual([false, true]);
    await fireEvent.click(view.button('Back to the list')!);
    expect([listShown(), view.selected(), view.button('Hide the list')]).toEqual([true, '1', undefined]);
  });
});
