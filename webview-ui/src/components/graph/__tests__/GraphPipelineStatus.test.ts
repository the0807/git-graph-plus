import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { PipelineState } from '../../../../../src/pipelines/types';
import { ready } from '../../../__tests__/pipelines-fixture';
import { applyStoreMessage } from '../../../lib/store-messages';
import { HOVER_DELAY_MS } from '../../../lib/hover-delay';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { pipelineStore } from '../../../lib/stores/pipelines.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

const icons = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('.pipeline-status')];

/** Come to an icon and stay until its card shows. */
async function rest(icon: HTMLElement, come: (icon: HTMLElement) => Promise<boolean> = fireEvent.mouseEnter) {
  if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await come(icon);
  vi.advanceTimersByTime(HOVER_DELAY_MS);
  await tick();
}

async function graph(...hashes: string[]) {
  commitStore.setData(makeGraphData(hashes.map(hash => makeCommit(hash, hash))));
  const { container } = renderCommitGraph();
  await tick();
  return container;
}

beforeEach(() => { uiStore.autoLoadHistory = false; });
afterEach(() => { vi.useRealTimers(); });

describe('pipeline status in the graph', () => {
  it('draws an icon named by the state, only where a commit has runs', async () => {
    const states: Array<[PipelineState, string]> = [
      ['passed', 'codicon-check'], ['failed', 'codicon-close'], ['running', 'codicon-loading codicon-modifier-spin'],
      ['pending', 'codicon-circle-filled'], ['canceled', 'codicon-circle-slash'],
    ];
    pipelineStore.data = ready(states.map(([state], i) => run(i, { hash: state, state })));
    const container = await graph(...states.map(([state]) => state), 'without');
    expect(icons(container).map(el => [el.getAttribute('aria-label'), el.querySelector('.codicon')?.className])).toEqual([
      ['Pipelines: Passed', expect.stringContaining(states[0][1])],
      ['Pipelines: Failed', expect.stringContaining(states[1][1])],
      ['Pipelines: Running', expect.stringContaining(states[2][1])],
      ['Pipelines: Pending', expect.stringContaining(states[3][1])],
      ['Pipelines: Canceled or skipped', expect.stringContaining(states[4][1])],
    ]);
  });

  it('fades in when the runs come, but not in a new row nor with motion off', async () => {
    const animate = vi.spyOn(Element.prototype, 'animate');
    try {
      const faded = () => new Set(animate.mock.contexts.filter(el => (el as Element).matches('.pipeline-status')));
      pipelineStore.data = ready([run(1, { hash: 'h1' })]);
      const container = await graph('h1', 'h2', 'h3');
      expect(icons(container)).toHaveLength(1);
      expect(faded().size).toBe(0);
      pipelineStore.data = ready([run(1, { hash: 'h1' }), run(2, { hash: 'h2' })]);
      await tick();
      await Promise.resolve();
      expect(faded()).toEqual(new Set([icons(container)[1]]));
      animate.mockClear();
      uiStore.animations = false;
      pipelineStore.data = ready([run(1, { hash: 'h1' }), run(2, { hash: 'h2' }), run(3, { hash: 'h3' })]);
      await tick();
      await Promise.resolve();
      expect(icons(container)).toHaveLength(3);
      expect(faded().size).toBe(0);
    } finally {
      animate.mockRestore();
    }
  });

  it('draws nothing with the setting off, or once the repository is switched', async () => {
    pipelineStore.data = ready([run(1, { hash: 'h1' })]);
    const container = await graph('h1');
    uiStore.showPipelineStatus = false;
    await tick();
    expect(icons(container)).toHaveLength(0);
    uiStore.showPipelineStatus = true;
    applyStoreMessage({ type: 'repoChanged', payload: { what: 'repo' } });
    await tick();
    expect(icons(container)).toHaveLength(0);
  });

  it('opens the run without selecting the row, by click and by key', async () => {
    pipelineStore.data = ready([run(1, { hash: 'h1' })]);
    const container = await graph('h1');
    const icon = icons(container)[0];
    expect(icon.tabIndex).toBe(0);
    await fireEvent.keyDown(icon, { key: 'Enter' });
    await fireEvent.click(icon);
    expect([uiStore.viewMode, pipelineStore.selectedRunId, uiStore.selectedCommitHash]).toEqual(['pipelines', '1', null]);
  });

  it('says on hover that the icon may be old, and until when', async () => {
    const until = Date.UTC(2026, 0, 1, 12);
    pipelineStore.data = ready([run(1, { hash: 'h1' })], { problem: { kind: 'rate-limited', until } });
    const container = await graph('h1');
    await rest(icons(container)[0]);
    const problem = () => document.querySelector('.pipeline-card .problem')?.textContent!.trim();
    expect(problem()).toBe(`github.com takes no more requests for now. Looks again at ${new Date(until).toLocaleTimeString('en', { timeStyle: 'short' })}.`);
    pipelineStore.data = ready([run(1, { hash: 'h1' })]);
    await tick();
    expect(problem()).toBeUndefined();
  });

  it('leaves a modifier click to the row', async () => {
    pipelineStore.data = ready([run(1, { hash: 'h1' })]);
    const container = await graph('h1');
    await fireEvent.click(icons(container)[0], { ctrlKey: true });
    expect([uiStore.viewMode, uiStore.selectedCommitHashes]).toEqual(['graph', ['h1']]);
  });

  it('shows the runs on hover outside the row, whose fading the card must not take', async () => {
    pipelineStore.data = ready([
      run(2, { hash: 'h1', name: 'Release', ref: 'v1', refKind: 'tag', state: 'failed', finishedAt: '2026-01-01T00:03:05Z' }),
      run(1, { hash: 'h1', state: 'pending', finishedAt: null }),
    ]);
    const container = await graph('h1');
    const icon = icons(container)[0];
    await rest(icon);
    const card = document.querySelector('.pipeline-card')!;
    expect(card.closest('.commit-row, .meta-row')).toBeNull();
    expect([card.id !== '', icon.getAttribute('aria-describedby')]).toEqual([true, card.id]);
    expect([...card.querySelectorAll('.run-line')].map(l => l.textContent!.replace(/\s+/g, ' ').trim()))
      .toEqual(['Release #2 v1 1:05', 'CI #1 main Pending']);
    expect(card.querySelector('.summary')!.textContent).toContain('Failed: 1 of 2');
    await fireEvent.mouseLeave(icon);
    expect(icon.hasAttribute('aria-describedby')).toBe(false);
    expect(document.querySelector('.pipeline-card')).toBeNull();
    await rest(icon, fireEvent.focus);
    expect(document.querySelector('.pipeline-card')).not.toBeNull();
    await fireEvent.blur(icon);
    expect(document.querySelector('.pipeline-card')).toBeNull();
    // A refresh can take the row away from under the pointer.
    await rest(icon);
    commitStore.setData(makeGraphData([makeCommit('h2', 'h2')]));
    await tick();
    expect(document.querySelector('.pipeline-card')).toBeNull();
  });

  it('hides the card for the context menu, and shows it again only once the mouse comes in anew', async () => {
    pipelineStore.data = ready([run(1, { hash: 'h1' })]);
    const container = await graph('h1');
    const icon = icons(container)[0];
    const card = () => document.querySelector('.pipeline-card');
    const wait = async () => { vi.advanceTimersByTime(HOVER_DELAY_MS); await tick(); };
    await rest(icon, el => { el.focus(); return fireEvent.mouseEnter(el); });
    expect(card()).not.toBeNull();
    await fireEvent.contextMenu(icon, { clientX: 10, clientY: 10 });
    await tick();
    expect(document.querySelector('.context-menu')).not.toBeNull();
    expect(card()).toBeNull();
    // The browser sends this one when the menu appears or moves under the mouse.
    await fireEvent.mouseEnter(icon, { clientX: 12, clientY: 10 });
    await wait();
    expect(card()).toBeNull();

    await fireEvent.contextMenu(icon, { clientX: 10, clientY: 10 });
    await fireEvent.keyDown(window, { key: 'Escape' });
    await tick();
    expect(document.querySelector('.context-menu')).toBeNull();
    expect(document.activeElement).toBe(icon);
    await fireEvent.mouseEnter(icon, { clientX: 10, clientY: 10 });
    await wait();
    expect(card()).toBeNull();
    await fireEvent.mouseLeave(icon);
    await fireEvent.mouseEnter(icon, { clientX: 14, clientY: 10 });
    await wait();
    expect(card()).not.toBeNull();
  });

  it('counts the time of a running one while the card is open, and only then', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const startedAt = '2026-01-01T00:00:00Z';
    vi.setSystemTime(Date.parse(startedAt) + 5000 - 2 * HOVER_DELAY_MS);
    pipelineStore.data = ready([run(1, { hash: 'h1', state: 'running', startedAt, finishedAt: null })]);
    const container = await graph('h1');
    // Whatever the graph itself started is over.
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    const timers = vi.getTimerCount();
    const time = () => document.querySelector('.pipeline-card .time')?.textContent;
    await rest(icons(container)[0]);
    expect(time()).toBe('0:05');
    vi.advanceTimersByTime(2000);
    await tick();
    expect(time()).toBe('0:07');
    await fireEvent.mouseLeave(icons(container)[0]);
    expect(vi.getTimerCount()).toBe(timers);
    vi.advanceTimersByTime(10_000);
    await rest(icons(container)[0]);
    expect(time()).toBe('0:17');
  });

  it('puts what failed first on the card, and a ref they share only once', async () => {
    pipelineStore.data = ready([run(3, { hash: 'h1' }), run(2, { hash: 'h1', workflow: '2', name: 'Lint', state: 'failed' })]);
    const container = await graph('h1');
    await rest(icons(container)[0]);
    const card = document.querySelector('.pipeline-card')!;
    expect([...card.querySelectorAll('.run-line')].map(l => l.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Lint #2 0:00', 'CI #3 0:00']);
    expect([...card.querySelectorAll('.ref-badge')].map(b => b.closest('.summary') !== null)).toEqual([true]);
  });

  it('sits once in the pinned columns when the graph scrolls sideways', async () => {
    pipelineStore.data = ready([run(1, { hash: 'h1' })]);
    const data = makeGraphData([makeCommit('h1', 'h1')]);
    commitStore.setData({ ...data, commitLeftMargin: [5000] });
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelector('.h-scroll')).not.toBeNull();
    expect(icons(container)).toHaveLength(1);
    expect(icons(container)[0].closest('.meta-row')).not.toBeNull();
  });

  it('takes the host\'s messages', () => {
    expect(applyStoreMessage({ type: 'pipelinesData', payload: ready([run(1, { hash: 'h1' })]) })).toBe(true);
    expect(pipelineStore.stateOf('h1')).toBe('passed');
    expect(applyStoreMessage({ type: 'setShowPipelineStatus', payload: { enabled: false } })).toBe(true);
    expect(uiStore.showPipelineStatus).toBe(false);
  });
});
