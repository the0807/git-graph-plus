import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { applyLog } from '../../../lib/apply-log';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { rowFlashStore } from '../../../lib/stores/row-effects.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { uiPrefs } from '../../../lib/stores/uiPrefs.svelte';
import type { CommitGraphData } from '../../../lib/types';
import { FILL_LIMIT } from '../../../lib/utils/auto-load';
import { packPaths } from '../../../../../src/git/graph-paths';
import { lanes, renderCommitGraph, makeCommit, makeGraphData } from './CommitGraph.helpers';

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

describe('CommitGraph auto-load history (issue #61)', () => {
  function graphDataWithMore(): CommitGraphData {
    const data = makeGraphData([
      makeCommit('h1', 'first'),
      makeCommit('h2', 'second', ['h1']),
    ]);
    data.hasMore = true;
    data.currentLimit = 100;
    return data;
  }

  // happy-dom reports 0 for layout metrics, so pin a realistic
  // scrolled-to-the-bottom state before dispatching the scroll event.
  function scrollToBottom(container: HTMLElement): HTMLElement {
    const graph = container.querySelector<HTMLElement>('.commit-graph');
    expect(graph).toBeTruthy();
    Object.defineProperty(graph, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(graph, 'scrollHeight', { value: 3000, configurable: true });
    Object.defineProperty(graph, 'scrollTop', { value: 2800, configurable: true });
    return graph!;
  }

  // The scroll handler checks for the bottom in its animation frame.
  const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()));

  // App sends the getLog, with the filters, for the limit asked here.
  let onLoadMore = vi.fn<(limit: number) => void>();
  beforeEach(() => { onLoadMore = vi.fn<(limit: number) => void>(); });

  it('asks for the next chunk on a scroll near the bottom when enabled', async () => {
    commitStore.setData(graphDataWithMore());
    uiStore.autoLoadHistory = true;
    const { container } = renderCommitGraph({ onLoadMore });
    await tick();

    await fireEvent.scroll(scrollToBottom(container));
    await nextFrame();
    await tick();

    expect(onLoadMore).toHaveBeenCalledTimes(1);
    // Same request as the "Load more" button: nextWindow(currentLimit).
    expect(onLoadMore).toHaveBeenCalledWith(300);
    expect(commitStore.loadingMore).toBe(true);
  });

  it('does nothing on scroll when the setting is disabled', async () => {
    commitStore.setData(graphDataWithMore());
    uiStore.autoLoadHistory = false;
    const { container } = renderCommitGraph({ onLoadMore });
    await tick();

    await fireEvent.scroll(scrollToBottom(container));
    await nextFrame();
    await tick();

    expect(onLoadMore).toHaveBeenCalledTimes(0);
    expect(commitStore.loadingMore).toBe(false);
  });

  it('does not auto-load while a load-more request is already in flight', async () => {
    commitStore.setData(graphDataWithMore());
    uiStore.autoLoadHistory = true;
    const { container } = renderCommitGraph({ onLoadMore });
    await tick();
    const graph = scrollToBottom(container);

    await fireEvent.scroll(graph);
    await nextFrame();
    await tick();
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    await fireEvent.scroll(graph);
    await nextFrame();
    await tick();

    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('leaves a new try after a failure to the button', async () => {
    commitStore.setData(graphDataWithMore());
    uiStore.autoLoadHistory = true;
    const { container } = renderCommitGraph({ onLoadMore });
    await tick();
    const scrollOnce = async () => { await fireEvent.scroll(scrollToBottom(container)); await nextFrame(); await tick(); };
    await scrollOnce();
    commitStore.failLoading();
    await tick();

    await scrollOnce();
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    await fireEvent.click(container.querySelector('.load-more-btn')!);
    expect(onLoadMore).toHaveBeenCalledTimes(2);
    commitStore.setData(graphDataWithMore());
    await tick();
    await scrollOnce();
    expect(onLoadMore).toHaveBeenCalledTimes(3);
  });

  it('does not auto-load when there is no more history', async () => {
    const data = graphDataWithMore();
    data.hasMore = false;
    commitStore.setData(data);
    uiStore.autoLoadHistory = true;
    const { container } = renderCommitGraph({ onLoadMore });
    await tick();

    await fireEvent.scroll(scrollToBottom(container));
    await nextFrame();
    await tick();

    expect(onLoadMore).toHaveBeenCalledTimes(0);
    expect(commitStore.loadingMore).toBe(false);
  });

  it('does not auto-load while a search is active', async () => {
    commitStore.setData(graphDataWithMore());
    uiStore.autoLoadHistory = true;
    const { container } = renderCommitGraph({ onLoadMore, searchMatchedHashes: new Set(['h1']) });
    await tick();

    await fireEvent.scroll(scrollToBottom(container));
    await nextFrame();
    await tick();

    expect(onLoadMore).toHaveBeenCalledTimes(0);
    expect(commitStore.loadingMore).toBe(false);
  });
});

describe('CommitGraph with rows that leave the view empty', () => {
  // What Simplify makes of a long history: a few rows, and nothing to scroll.
  function folded(currentLimit: number, rows = 2): CommitGraphData {
    const commits = Array.from({ length: rows }, (_, i) => makeCommit(`h${i}`, `c${i}`, i < rows - 1 ? [`h${i + 1}`] : []));
    return { ...makeGraphData(commits), hasMore: true, currentLimit };
  }

  const onLoadMore = vi.fn<(limit: number) => void>();
  let clientHeight: MockInstance;
  beforeEach(() => {
    onLoadMore.mockClear();
    uiStore.autoLoadHistory = true;
    clientHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  });
  afterEach(() => { clientHeight.mockRestore(); });

  async function show(data: CommitGraphData): Promise<void> {
    commitStore.setData(data);
    renderCommitGraph({ onLoadMore });
    await tick();
  }

  it('loads on without a scroll, twice as far each time, until they fill it', async () => {
    await show(folded(200));
    expect(onLoadMore.mock.calls).toEqual([[400]]);
    commitStore.setData(folded(400));
    await tick();
    expect(onLoadMore.mock.calls).toEqual([[400], [800]]);
    commitStore.setData(folded(800, 100));
    await tick();
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('loads on once Simplify folds the rows', async () => {
    await show(folded(200, 100));
    expect(onLoadMore).not.toHaveBeenCalled();
    commitStore.setData({ ...folded(200), viewOnly: true });
    await tick();
    expect(onLoadMore.mock.calls).toEqual([[400]]);
  });

  it('does not ask again by itself after a load that failed', async () => {
    await show(folded(200));
    commitStore.setLoadingMore(false);
    await tick();
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('leaves the rest to the button far down', async () => {
    await show(folded(FILL_LIMIT));
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('waits with the setting off', async () => {
    uiStore.autoLoadHistory = false;
    await show(folded(200));
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('waits behind another tab, until it is shown', async () => {
    clientHeight.mockReturnValue(0);
    await show(folded(200));
    expect(onLoadMore).not.toHaveBeenCalled();
    clientHeight.mockReturnValue(600);
    window.dispatchEvent(new Event('resize'));
    await tick();
    expect(onLoadMore.mock.calls).toEqual([[400]]);
  });
});

describe('CommitGraph after another tab took its place', () => {
  const commits = Array.from({ length: 60 }, (_, i) => makeCommit(`h${i}`, `c${i}`, i < 59 ? [`h${i + 1}`] : []));
  commits[2].refs = [{ type: 'head', name: 'main' }];
  const jumps = { headJumpNonce: 1, revealRequest: { hash: 'h50', nonce: 1 }, searchMatchedHashes: new Set(['h40']), searchNavigateHash: 'h40' };
  const graphOf = (container: HTMLElement) => container.querySelector<HTMLElement>('.commit-graph')!;

  /** A graph scrolled to 615, with the jumps of `jumps` made before. */
  async function leaveAt615() {
    commitStore.setData(makeGraphData(commits));
    const spy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const { container, rerender, unmount } = renderCommitGraph();
    await rerender(jumps);
    await new Promise(r => setTimeout(r, 600)); // the glide
    graphOf(container).scrollTop = 615;
    await fireEvent.scroll(graphOf(container));
    await new Promise(r => requestAnimationFrame(r));
    unmount();
    return spy;
  }

  it('is where it was left, and makes no jump again', async () => {
    await leaveAt615();
    rowFlashStore.reset();
    const { container } = renderCommitGraph(jumps);
    await tick();
    expect(graphOf(container).scrollTop).toBe(615);
    expect(rowFlashStore.hashes.size).toBe(0);
  });

  it('follows its row when commits came in meanwhile, and makes a jump asked for meanwhile', async () => {
    await leaveAt615();
    commitStore.setData(makeGraphData([makeCommit('new', 'new', ['h0']), ...commits]));
    const { container, unmount } = renderCommitGraph(jumps);
    await tick();
    expect(graphOf(container).scrollTop).toBe(645);
    unmount();
    const next = renderCommitGraph({ ...jumps, headJumpNonce: 2 });
    await tick();
    expect([...rowFlashStore.hashes]).toContain('h2');
    await vi.waitFor(() => expect(graphOf(next.container).scrollTop).toBeLessThan(90));
  });
});

describe('CommitGraph while its rows change', () => {
  const rows = (...hashes: string[]) => makeGraphData(hashes.map(h => makeCommit(h, h)));
  const old = Array.from({ length: 60 }, (_, i) => `h${i}`);

  it.each([
    ['stays at its row when commits come in above', 615, ['n1', 'n2', ...old], 675],
    ['shows new commits when it is at the top', 0, ['n1', ...old], 0],
    ['stays at its row when a fold above it closes', 615, old.filter(h => h !== 'h3' && h !== 'h4'), 555],
    ['stays where it is for Load more', 615, [...old, 'h60', 'h61'], 615],
    ['starts at the top of another repository', 615, ['x', 'y'], 0],
  ])('%s', async (_name, from, next, to) => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    commitStore.setData(rows(...old));
    const { container } = renderCommitGraph();
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    graph.scrollTop = from;
    commitStore.setData(rows(...next));
    await tick();
    expect(graph.scrollTop).toBe(to);
  });

  it('moves to a fold with a copy of the old graph, which is no part of the new one', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    applyLog(rows(...old));
    const { container } = renderCommitGraph();
    await tick();
    const animate = vi.spyOn(Element.prototype, 'animate');
    applyLog({ ...rows(...old.filter(h => h !== 'h3')), viewOnly: true });
    await tick();
    await tick();
    const ghost = container.querySelector<HTMLElement>('.graph-ghost')!;
    const goingRows = [...ghost.querySelectorAll<HTMLElement>('.commit-row')].filter(r => r.style.visibility !== 'hidden');
    expect(goingRows.map(r => r.querySelector('.commit-subject')?.textContent)).toEqual(['h3']);
    expect(ghost.inert).toBe(true);
    expect(ghost.querySelector('[data-hash], [id]')).toBeNull();
    // The row below the fold starts one row further down.
    const h4 = container.querySelector('[data-hash="h4"]')!;
    const moves = animate.mock.calls.filter((_, i) => animate.mock.contexts[i] === h4);
    expect(moves[0][0]).toEqual([{ translate: '0 30px' }, { translate: '0 0px' }]);
    applyLog(rows(...old.filter(h => h !== 'h3'))); // changes nothing: the move goes on
    await tick();
    expect(container.querySelector('.graph-ghost')).toBe(ghost);
  });

  it('keeps the lines that stay as they were, in their place', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    // Below a header of 28.6 px.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, this.matches('.scroll-content') ? 28.6 : 0, 0, 0);
    });
    // In two lanes, or the lines of the rows on screen would be the same without one.
    const inLanes = (...hashes: string[]): CommitGraphData => ({
      ...rows(...hashes), dots: { x: hashes.map(h => Number(h.slice(1)) % 2), color: hashes.map(() => 0), marks: {} },
    });
    applyLog(inLanes(...old));
    const { container } = renderCommitGraph();
    await tick();
    // jsdom computes none by itself.
    container.querySelector<HTMLElement>('.scroll-content')!.style.opacity = '1';
    const animate = vi.spyOn(Element.prototype, 'animate');
    applyLog(inLanes(...old.filter(h => h !== 'h3')));
    await tick();
    await tick();
    const ghost = container.querySelector<HTMLElement>('.graph-ghost')!;
    expect(ghost.style.top).toBe('28.6px');
    // Added up, the two are always as strong as one.
    const both = container.querySelector('.scroll-content > .graph-ghost-lines')!;
    const [now, before] = [...both.children] as SVGSVGElement[];
    const live = container.querySelector('.scroll-content > svg.graph-lines')!;
    const maskIds = [live, now, before].map(svg => {
      const mask = svg.querySelector('mask')!;
      expect(svg.querySelector('.graph-rails')!.getAttribute('mask')).toBe(`url(#${mask.id})`);
      return mask.id;
    });
    expect(new Set(maskIds).size).toBe(maskIds.length);
    const fades = (svg: Element) => animate.mock.calls.filter((_, i) => animate.mock.contexts[i] === svg).map(([frames]) => frames);
    expect([fades(now), fades(before)]).toEqual([[[{ opacity: 0 }, { opacity: 1 }]], [[{ opacity: 1 }, { opacity: 0 }]]]);
    expect(before.style.mixBlendMode).toBe('plus-lighter');
    expect(ghost.querySelector('.graph-lines')).toBeNull();
  });

  it('keeps the uncommitted row at the top of the view, and has it come from the header and go there', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    applyLog(rows('UNCOMMITTED', ...old));
    const { container } = renderCommitGraph();
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    const pinned = () => container.querySelector('.scroll-content .pinned-row');
    const shown = () => container.querySelectorAll('.scroll-content [data-hash="UNCOMMITTED"]').length;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, this.matches('.scroll-content') ? -graph.scrollTop : 0, 0, 0);
    });
    const dots = () => pinned()!.querySelectorAll('.graph-lines > circle').length;
    graph.scrollTop = 1215;
    await fireEvent.scroll(graph);
    await new Promise<void>(r => requestAnimationFrame(() => r()));
    await tick();
    expect(container.querySelector('[data-hash="h0"]')).toBeNull();
    expect([shown(), dots(), pinned()!.classList.contains('stuck')]).toEqual([1, 1, true]);

    const animate = vi.spyOn(Element.prototype, 'animate');
    const movesOf = (el: Element) => animate.mock.calls.filter((_, i) => animate.mock.contexts[i] === el).map(([frames]) => frames);
    applyLog(rows(...old));
    await tick();
    await tick();
    // The commits stay where they are.
    expect([graph.scrollTop, shown()]).toEqual([1185, 0]);
    const going = container.querySelector('.graph-ghost > .pinned-row')!;
    expect(movesOf(going)).toEqual([[{ translate: '0 0px' }, { translate: '0 -30px' }]]);
    expect(going.querySelector('[data-hash]')).toBeNull();

    applyLog(rows('UNCOMMITTED', ...old));
    await tick();
    await tick();
    expect([graph.scrollTop, shown()]).toEqual([1215, 1]);
    expect(movesOf(pinned()!)).toEqual([[{ translate: '0 -30px' }, { translate: '0 0px' }]]);
    expect(container.querySelector<HTMLElement>('.graph-ghost')!.style.top).toBe('1245px');
  });

  it('keeps the old lines in place when a row above the view goes', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    // A line down to each row from the one above, by rows.
    const lined = (...hashes: string[]): CommitGraphData => ({
      ...rows(...hashes), paths: packPaths(hashes.slice(1).map((_, i) => ({ points: lanes(i % 2, i, i % 2, i + 1), color: 0 }))),
    });
    applyLog(lined(...old));
    const { container } = renderCommitGraph();
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    graph.scrollTop = 615;
    const animate = vi.spyOn(Element.prototype, 'animate');
    applyLog(lined(...old.slice(1)));
    await tick();
    await tick();
    expect(graph.scrollTop).toBe(585);
    const before = container.querySelector('.graph-ghost-lines')!.children[1];
    const path = [...before.querySelectorAll('path')].at(-1)!;
    const y = Number(/^M \S+ (\S+)/.exec(path.getAttribute('d')!)![1]);
    const [frames] = animate.mock.calls.find((_, i) => animate.mock.contexts[i] === path)!;
    const startsAt = (frames as Keyframe[]).map(({ d }) => Number(/M \S+ (\S+)/.exec(String(d))![1]));
    expect(startsAt).toEqual([y - 30, y - 30]);
  });

  it.each([
    // The branch goes up over them: from the lowest to its new badge.
    ['one after another for a pull', 'main', { h2: 73, h1: 147, h0: 220 }],
    ['all at once for a checkout of another branch', 'other', { h2: undefined, h1: undefined, h0: undefined }],
  ])('takes the dots of the commits not pulled away %s', async (_name, next, starts) => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const show = (current: string, at: string, behind: number) => {
      const chain = ['h0', 'h1', 'h2', 'h3', 'h4'].map((h, i, all) => makeCommit(h, h, all.slice(i + 1, i + 2)));
      chain[0].refs = [{ type: 'remote-branch', name: 'main', remote: 'origin' }];
      const head = chain.find(c => c.hash === at)!;
      head.refs = [...head.refs, { type: 'head', name: current }];
      branchStore.branches = [{ name: current, current: true, upstream: behind > 0 ? 'origin/main' : undefined, ahead: 0, behind, hash: at }];
      applyLog(makeGraphData(chain));
    };
    show('main', 'h3', 3);
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelectorAll('.remote-dot')).toHaveLength(3);
    const animate = vi.spyOn(Element.prototype, 'animate');
    show(next, next === 'main' ? 'h0' : 'h4', 0);
    await tick();
    await tick();
    const going = [...container.querySelectorAll('.graph-ghost .remote-dot')];
    const delays = going.map(dot => {
      const [, timing] = animate.mock.calls[animate.mock.contexts.indexOf(dot)];
      return [dot.closest('.commit-row')!.querySelector('.commit-subject')!.textContent, (timing as KeyframeAnimationOptions).delay];
    });
    expect(Object.fromEntries(delays)).toEqual(starts);
  });

  it("fills the branch's badge in the place of the remote's as the last dot goes", async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const show = (at: string, behind: number) => {
      const chain = ['h0', 'h1', 'h2', 'h3'].map((h, i, all) => makeCommit(h, h, all.slice(i + 1, i + 2)));
      chain[0].refs = [{ type: 'remote-branch', name: 'main', remote: 'origin' }];
      const head = chain.find(c => c.hash === at)!;
      head.refs = [...head.refs, { type: 'head', name: 'main' }];
      branchStore.branches = [{ name: 'main', current: true, upstream: 'origin/main', ahead: 0, behind, hash: at }];
      applyLog(makeGraphData(chain));
    };
    show('h2', 2);
    const { container } = renderCommitGraph();
    await tick();
    const animate = vi.spyOn(Element.prototype, 'animate');
    show('h0', 0);
    await tick();
    await tick();
    const badge = container.querySelector<HTMLElement>('.visible-rows .badge-head')!;
    expect([badge.querySelector('.ref-name')!.textContent, badge.classList.contains('motion-fill'), badge.style.animationDelay]).toEqual(['origin/main', true, '220ms']);
    // Neither fades over the other.
    const old = [...container.querySelectorAll('.graph-ghost .ref-badge')].find(el => el.textContent.trim() === 'origin/main')!;
    const framesOf = (el: Element) => animate.mock.calls.filter((_, i) => animate.mock.contexts[i] === el).map(([frames]) => frames);
    for (const el of [old, badge]) {
      expect(framesOf(el)).toContainEqual([{ opacity: 0 }, { opacity: 0 }]);
      expect(framesOf(el)).not.toContainEqual([{}, { opacity: 0 }]);
      expect(framesOf(el)).not.toContainEqual([{ opacity: 0 }, {}]);
    }
    // The next change ends it.
    show('h0', 0);
    applyLog(rows('h9', 'h0'));
    await tick();
    expect(container.querySelector('.motion-fill')).toBeNull();
    expect(container.textContent).not.toContain('origin/main');
  });

  it('brings the cloud to a badge as its branch gets an upstream', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const show = (upstream?: string) => {
      const commit = makeCommit('h0', 'h0');
      commit.refs = [{ type: 'head', name: 'main' }, { type: 'remote-branch', name: 'main', remote: 'origin' }];
      branchStore.branches = [{ name: 'main', current: true, upstream, ahead: 0, behind: 0, hash: 'h0' }];
      applyLog(makeGraphData([commit]), { linked: true });
    };
    show();
    const { container } = renderCommitGraph();
    await tick();
    const animate = vi.spyOn(Element.prototype, 'animate');
    const cloud = () => container.querySelector('.visible-rows .badge-head .badge-cloud');
    show('origin/main');
    await tick();
    await tick();
    expect(animate.mock.contexts).toContain(cloud());
    // It stays until it has gone, and the next change ends that.
    show();
    await tick();
    await tick();
    expect(animate.mock.contexts).toContain(cloud());
    applyLog(rows('h9', 'h0'));
    await tick();
    expect(cloud()).toBeNull();
  });

  it('fades in another repository, with nothing moving from the one before', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    applyLog(rows('UNCOMMITTED', ...old));
    const { container } = renderCommitGraph();
    await tick();
    const animate = vi.spyOn(Element.prototype, 'animate');
    applyLog(rows('UNCOMMITTED', 'x1', 'x2'));
    await tick();
    await tick();
    expect(container.querySelector('.graph-ghost')).toBeNull();
    expect(animate.mock.calls.map(([frames]) => frames)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    expect(animate.mock.contexts[0]).toBe(container.querySelector('.scroll-content'));
  });

  it('fades the badges a source filter takes away, once its log is there', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const log = () => {
      const data = rows(...old);
      data.commits[1].refs = [{ type: 'remote-branch', name: 'dev', remote: 'origin' }];
      return data;
    };
    applyLog(log());
    const { container, rerender } = renderCommitGraph({ remoteFilter: [] });
    await tick();
    const badges = (root: Element) => [...root.querySelectorAll<HTMLElement>('.ref-badge')];
    commitStore.setLoading(true);
    await rerender({ remoteFilter: [':local'] });
    expect(badges(container).map(b => b.textContent.trim())).toEqual(['origin/dev']);
    applyLog(log());
    await tick();
    await tick();
    const ghost = container.querySelector('.graph-ghost')!;
    expect(badges(ghost).map(b => b.style.visibility)).toEqual(['visible']);
    expect(ghost.querySelector<HTMLElement>('.commit-row')!.style.visibility).toBe('hidden');
    expect(badges(container.querySelector('.visible-rows')!)).toEqual([]);
  });

  it('stays, dimmed, while another filter loads, and says so on the first load', async () => {
    commitStore.setLoading(true);
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelector('.empty-state .spinner')).not.toBeNull();
    commitStore.setData(rows(...old));
    await tick();
    commitStore.setLoading(true);
    await tick();
    expect(container.querySelector('.empty-state')).toBeNull();
    expect(container.querySelector('.commit-graph.reloading .commit-row')).not.toBeNull();
    commitStore.setData(rows(...old.slice(5)));
    await tick();
    expect(container.querySelector('.reloading')).toBeNull();
  });

  it('catches up when commits came in while it was behind another editor tab', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    commitStore.setData(rows(...old));
    const { container } = renderCommitGraph();
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    graph.scrollTop = 615;
    await fireEvent.scroll(graph);
    await new Promise(r => requestAnimationFrame(r));
    height.mockReturnValue(0);
    commitStore.setData(rows('n1', ...old));
    await tick();
    height.mockReturnValue(300);
    window.dispatchEvent(new Event('resize'));
    await tick();
    expect(graph.scrollTop).toBe(645);
  });
});

describe('CommitGraph revealRequest', () => {
  it('scrolls the revealed commit into view without the search highlight', async () => {
    const commits = Array.from({ length: 60 }, (_, i) => makeCommit(`h${i}`, `c${i}`, i < 59 ? [`h${i + 1}`] : []));
    commitStore.setData(makeGraphData(commits));
    const { container, rerender } = renderCommitGraph({ revealRequest: null });
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    Object.defineProperty(graph, 'clientHeight', { configurable: true, get: () => 400 });
    expect(graph.scrollTop).toBe(0);

    await rerender({ revealRequest: { hash: 'h50', nonce: 1 } });
    await tick();

    expect(graph.scrollTop).toBeGreaterThan(0);
    expect(container.querySelector('.search-current')).toBeNull();
    // Selected by whoever reveals it, so it needs no flash.
    expect(rowFlashStore.hashes.size).toBe(0);
  });

  it('flashes HEAD when jumped to, but not a search result, which has its own mark', async () => {
    const head = makeCommit('h1', 'head', ['h2']);
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([head, makeCommit('h2', 'parent')]));
    const { container, rerender } = renderCommitGraph();
    await rerender({ searchMatchedHashes: new Set(['h2']), searchNavigateHash: 'h2' });
    await tick();
    expect(container.querySelector('.search-current')).not.toBeNull();
    expect(container.querySelector('.row-flash')).toBeNull();
    // Found beyond the loaded commits, it is revealed.
    Object.defineProperty(container.querySelector('.commit-graph')!, 'clientHeight', { configurable: true, get: () => 400 });
    await rerender({ revealRequest: { hash: 'h2', nonce: 1 } });
    await tick();
    expect(container.querySelector('.row-flash')).toBeNull();
    await rerender({ headJumpNonce: 1 });
    await tick();
    expect(container.querySelector('.commit-row.row-flash')?.getAttribute('data-hash')).toBe('h1');
  });

  it('flashes a HEAD that had to be loaded for the jump, but not one that is selected', async () => {
    const head = makeCommit('h1', 'head');
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([head]));
    const { container, rerender } = renderCommitGraph();
    Object.defineProperty(container.querySelector('.commit-graph')!, 'clientHeight', { configurable: true, get: () => 400 });
    uiStore.selectCommit('h1');
    await rerender({ revealRequest: { hash: 'h1', nonce: 1 } });
    await tick();
    expect(container.querySelector('.row-flash')).toBeNull();
    uiStore.selectCommit(null);
    await rerender({ revealRequest: { hash: 'h1', nonce: 2 } });
    await tick();
    expect(container.querySelector('.row-flash')?.getAttribute('data-hash')).toBe('h1');
  });

  function setHeight(el: HTMLElement, h: number) {
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => h });
  }

  it('outlines the row a parent link jumped from while the parent is selected', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'child', ['h2']), makeCommit('h2', 'parent')]));
    const { container } = renderCommitGraph();
    await tick();
    uiStore.noteJump('h1', 'h2');
    uiStore.selectCommit('h2');
    await tick();
    const rows = container.querySelectorAll('.commit-row');
    expect(rows[0].classList.contains('jump-origin')).toBe(true);
    expect(rows[1].classList.contains('jump-origin')).toBe(false);
    uiStore.selectCommit('h1');
    await tick();
    expect(container.querySelector('.jump-origin')).toBeNull();
  });

  it('waits until a hidden graph is laid out before scrolling', async () => {
    const commits = Array.from({ length: 60 }, (_, i) => makeCommit(`h${i}`, `c${i}`, i < 59 ? [`h${i + 1}`] : []));
    commitStore.setData(makeGraphData(commits));
    const { container, rerender } = renderCommitGraph({ revealRequest: null });
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;

    // Webview hidden behind another tab: no layout yet.
    setHeight(graph, 0);
    await rerender({ revealRequest: { hash: 'h50', nonce: 1 } });
    await tick();
    expect(graph.scrollTop).toBe(0);

    // Panel becomes visible and gets its size.
    setHeight(graph, 400);
    window.dispatchEvent(new Event('resize'));
    await tick();
    await vi.waitFor(() => expect(graph.scrollTop).toBe(50 * 30 - 400 / 2 + 30 / 2));
  });

  it('scrolls to a row hidden under the bottom edge by the sticky column header', async () => {
    const commits = Array.from({ length: 60 }, (_, i) => makeCommit(`h${i}`, `c${i}`, i < 59 ? [`h${i + 1}`] : []));
    commitStore.setData(makeGraphData(commits));
    const { container, rerender } = renderCommitGraph({ revealRequest: null });
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    Object.defineProperty(container.querySelector('.graph-header')!, 'offsetHeight', { configurable: true, get: () => 33 });
    setHeight(graph, 300);
    window.dispatchEvent(new Event('resize'));
    await tick();

    // Row 9 spans 270-300 of the rows: within clientHeight (300), but the
    // 33px header leaves only 267 for rows, so it is out of sight.
    await rerender({ revealRequest: { hash: 'h9', nonce: 1 } });
    await tick();
    await vi.waitFor(() => expect(graph.scrollTop).toBe(9 * 30 - (300 - 33) / 2 + 30 / 2));
  });

  it('scrolls up the selected row the details panel would cover, and only that', async () => {
    const commits = Array.from({ length: 60 }, (_, i) => makeCommit(`h${i}`, `c${i}`, i < 59 ? [`h${i + 1}`] : []));
    commitStore.setData(makeGraphData(commits));
    const { container } = renderCommitGraph();
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    const resize = async (height: number) => {
      setHeight(graph, height);
      window.dispatchEvent(new Event('resize'));
      await tick();
    };
    // Rows are 30px; the panel leaves 300 of 600px, so rows 0-9 stay in sight.
    for (const [why, hash, height, scrollTop] of [
      ['covered: just above the panel, with a margin', 'h15', 300, 16 * 30 - 300 + 3 * 30],
      ['still visible', 'h5', 300, 0],
      ['scrolled away before', 'h40', 300, 0],
      ['a very short graph keeps the row itself in view', 'h15', 60, 16 * 30 - 60],
      ['behind another tab', 'h15', 0, 0],
    ] as const) {
      graph.scrollTop = 0;
      uiStore.selectCommit(hash);
      await resize(600);
      await resize(height);
      expect(graph.scrollTop, why).toBe(scrollTop);
    }
    // Closing the panel leaves the scroll where it is.
    graph.scrollTop = 270;
    await resize(600);
    expect(graph.scrollTop).toBe(270);
  });

  it('centers against the current height, not a stale one (bottom panel just opened)', async () => {
    const commits = Array.from({ length: 60 }, (_, i) => makeCommit(`h${i}`, `c${i}`, i < 59 ? [`h${i + 1}`] : []));
    commitStore.setData(makeGraphData(commits));
    const { container, rerender } = renderCommitGraph({ revealRequest: null });
    await tick();
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    setHeight(graph, 800);
    window.dispatchEvent(new Event('resize'));
    await tick();

    // The bottom panel opens with the reveal; the graph shrinks before any resize event.
    setHeight(graph, 300);
    await rerender({ revealRequest: { hash: 'h50', nonce: 1 } });
    await tick();
    await vi.waitFor(() => expect(graph.scrollTop).toBe(50 * 30 - 300 / 2 + 30 / 2));
  });
});

describe('CommitGraph follows the messages of a wide graph', () => {
  it('goes on after a narrow graph was shown in between', async () => {
    const show = async (lanes: number) => {
      const commits = Array.from({ length: 200 }, (_, i) => makeCommit(`h${i}`, `commit ${i}`));
      commitStore.setData({ ...makeGraphData(commits), commitLeftMargin: commits.map(() => lanes * 12) });
      await tick();
    };
    const { container } = renderCommitGraph();
    await show(500);
    const graph = container.querySelector<HTMLElement>('.commit-graph')!;
    const scrollDown = async (to: number) => {
      graph.scrollTop = to;
      await fireEvent.scroll(graph);
      await new Promise<void>(r => requestAnimationFrame(() => r()));
    };
    await scrollDown(600);
    expect(graph.scrollLeft).toBeGreaterThan(1000);

    await show(1);
    // What the browser does once there is nothing left to scroll to.
    graph.scrollLeft = 0;
    await show(500);
    await scrollDown(900);

    expect(uiPrefs.followMessages).toBe(true);
    expect(graph.scrollLeft).toBeGreaterThan(1000);
  });
});
