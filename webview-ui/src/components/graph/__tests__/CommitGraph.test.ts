import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { signatureStore } from '../../../lib/stores/signatures.svelte';
import { avatarStore } from '../../../lib/stores/avatars.svelte';
import { modalStore } from '../../../lib/stores/modals.svelte';
import { postFromHost } from '../../../__tests__/host-reply';
import { renderCommitGraph, makeCommit, makeGraphData, makeStyledGraphData, renderedPathDs } from './CommitGraph.helpers';

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

describe('CommitGraph smoke', () => {
  it('renders without crashing when commits are empty', () => {
    const { container } = renderCommitGraph();
    // No commit rows expected, but the container should exist.
    expect(container).toBeTruthy();
    expect(container.querySelectorAll('.commit-row').length).toBe(0);
  });

  it('renders one row per commit when commits are populated', async () => {
    commitStore.setData(makeGraphData([
      makeCommit('h1', 'first'),
      makeCommit('h2', 'second', ['h1']),
      makeCommit('h3', 'third', ['h2']),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelectorAll('.commit-row').length).toBe(3);
  });

  it('has the column of the pipeline icons before they are here, with less space around it, unless they are off', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'first')]));
    const { container } = renderCommitGraph();
    await tick();
    const pads = () => ['--message-pad', '--author-pad'].map(name => container.querySelector<HTMLElement>('.commit-graph')!.style.getPropertyValue(name));
    expect(container.querySelector<HTMLElement>('.col-status')!.style.width).toBe('20px');
    expect(pads()).toEqual(['4px', '8px']);
    uiStore.showPipelineStatus = false;
    await tick();
    expect(container.querySelector('.col-status')).toBeNull();
    expect(pads()).toEqual(['10px', '10px']);
  });

  it('labels the UNCOMMITTED row with the number of files, and says what it is made of', async () => {
    commitStore.setData(makeGraphData([
      { ...makeCommit('UNCOMMITTED', 'Uncommitted changes'), uncommitted: { staged: 2, unstaged: 3, total: 4, modified: 4, added: 0, deleted: 0 } },
      makeCommit('h1', 'first'),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0];
    expect(row.querySelector('.commit-subject')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Uncommitted Changes 4');
    expect(row.querySelector('.count-pill')!.getAttribute('aria-label')).toBe('4 changed file(s) (2 staged, 3 unstaged)');
  });

  it('clicking the UNCOMMITTED row opens the SCM view and leaves the selected commit', async () => {
    commitStore.setData(makeGraphData([
      makeCommit('UNCOMMITTED', 'Uncommitted changes'),
      makeCommit('h1', 'first'),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    await fireEvent.click(rows[1]);
    await fireEvent.click(rows[0]);
    await tick();
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'openScmView')).toBe(true);
    expect(uiStore.selectedCommitHash).toBe('h1');
  });

  it('right-clicking the UNCOMMITTED row opens an Amend menu, then the amend modal + SCM', async () => {
    const { modalStore } = await import('../../../lib/stores/modals.svelte');
    const head = makeCommit('h1', 'first');
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([
      makeCommit('UNCOMMITTED', 'Uncommitted changes'),
      head,
    ]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 1, behind: 0, hash: 'h1' },
    ];
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0];
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    // The single menu item is "Amend '{ref}'" (ref = current branch); click it.
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^amend 'main'$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();
    expect(modalStore.amend.show).toBe(true);
    expect(modalStore.amend.hash).toBe('h1');
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'openScmView')).toBe(true);
    modalStore.closeAmend();
  });

  it('right-clicking the HEAD commit opens the amend modal + SCM', async () => {
    const { modalStore } = await import('../../../lib/stores/modals.svelte');
    const head = makeCommit('h2', 'latest', ['h1']);
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([head, makeCommit('h1', 'first')]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 1, behind: 0, hash: 'h2' },
    ];
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0]; // HEAD row
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^amend last commit$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();
    expect(modalStore.amend.show).toBe(true);
    expect(modalStore.amend.hash).toBe('h2');
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'openScmView')).toBe(true);
    modalStore.closeAmend();
  });

  it('offers Revert Commit only for ancestors of HEAD, not for a commit on another branch', async () => {
    const feature = makeCommit('f1', 'feature work', ['h1']);
    feature.refs = [{ type: 'branch', name: 'feature' }];
    const head = makeCommit('h2', 'latest', ['h1']);
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([feature, head, makeCommit('h1', 'first')]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h2' },
      { name: 'feature', current: false, ahead: 0, behind: 0, hash: 'f1' },
    ];
    const { container } = renderCommitGraph();
    await tick();
    const menuLabels = async (index: number) => {
      await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[index], { clientX: 10, clientY: 10 });
      await tick();
      const labels = Array.from(container.querySelectorAll<HTMLElement>('*'))
        .filter(el => el.children.length === 0)
        .map(el => (el.textContent ?? '').trim());
      await fireEvent.keyDown(window, { key: 'Escape' });
      await tick();
      return labels;
    };
    expect(await menuLabels(0)).not.toContain('Revert'); // f1, on feature only
    expect(await menuLabels(2)).toContain('Revert');     // h1, an ancestor of HEAD
  });

  it.each([
    ['Revert', 'revert', { commit: 'h1' }],
    ["Rebase 'main' to Here", 'rebase', { onto: 'f1' }],
  ] as const)('%s confirms with the right-clicked commit', async (label, type, payload) => {
    const feature = makeCommit('f1', 'feature work', ['h1']);
    feature.refs = [{ type: 'branch', name: 'feature' }];
    const head = makeCommit('h2', 'latest', ['h1']);
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([feature, head, makeCommit('h1', 'first')]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h2' },
      { name: 'feature', current: false, ahead: 0, behind: 0, hash: 'f1' },
    ];
    const { container } = renderCommitGraph();
    await tick();
    const row = type === 'revert' ? 2 : 0;
    await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[row], { clientX: 10, clientY: 10 });
    await tick();
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && el.textContent?.trim() === label)!;
    await fireEvent.click(item);
    await tick(); await tick();
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal-overlay button.primary')!);
    await tick();
    const sent = globalThis.__postedMessages.map(m => m.data as { type: string; payload: Record<string, unknown> });
    expect(sent.find(m => m.type === type)?.payload).toMatchObject(payload);
    expect(document.querySelector('.modal-overlay')).toBeNull();
  });

  it('keeps ↑/↓ off the graph while a modal it opened itself is showing', async () => {
    const head = makeCommit('h2', 'latest', ['h1']);
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([head, makeCommit('h1', 'first')]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h2' }];
    const { container } = renderCommitGraph();
    await tick();
    await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[1], { clientX: 10, clientY: 10 });
    await tick();
    const revert = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && el.textContent?.trim() === 'Revert')!;
    await fireEvent.click(revert);
    await tick(); await tick();
    expect(document.querySelector('.modal-overlay')).not.toBeNull();
    uiStore.selectedCommitHash = 'h2';
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick();
    expect(uiStore.selectedCommitHash).toBe('h2');
    await fireEvent.keyDown(window, { key: 'Escape' });
    await tick(); await tick();
    expect(modalStore.anyOpen).toBe(false);
    uiStore.selectedCommitHash = null;
  });

  it('right-clicking an older commit offers Create Amend Commit, prefilled, posting commitAmendFixup', async () => {
    const head = makeCommit('h2', 'latest', ['h1']);
    head.refs = [{ type: 'head', name: 'main' }];
    const target = makeCommit('h1', 'first');
    target.body = 'Original body';
    commitStore.setData(makeGraphData([head, target]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 1, behind: 0, hash: 'h2' },
    ];
    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[1]; // h1
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    await fireEvent.mouseEnter(screen.getByRole('menuitem', { name: 'Create Autosquash Commit' }));
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^create amend commit$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();

    const textarea = document.querySelector<HTMLTextAreaElement>('#amend-fixup-message')!;
    expect(textarea.value).toBe('first\n\nOriginal body');
    await fireEvent.input(textarea, { target: { value: 'Better first' } });
    postFromHost('uncommittedDiffData', { staged: [], unstaged: [] });
    await tick();
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    const sent = globalThis.__postedMessages.map(m => m.data as { type?: string; payload?: unknown })
      .find(m => m.type === 'commitAmendFixup');
    expect(sent?.payload).toEqual({ commit: 'h1', message: 'Better first' });
  });

  it('offers a top-level New Worktree item on a branch row (no submenu hover needed) and posts its startPoint', async () => {
    const head = makeCommit('h1', 'first');
    head.refs = [{ type: 'head', name: 'main' }];
    const feat = makeCommit('h2', 'feat work', ['h1']);
    feat.refs = [{ type: 'branch', name: 'develop' }];
    commitStore.setData(makeGraphData([feat, head]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h1' },
      { name: 'develop', current: false, ahead: 0, behind: 0, hash: 'h2' },
    ];
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0]; // develop row
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    // Top-level (flat) item is present WITHOUT hovering into the branch submenu.
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^new worktree$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();
    const msg = globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: { startPoint?: string } })
      .find(m => m.type === 'worktreeAddModalRequest');
    expect(msg?.payload?.startPoint).toBe('develop');
  });

  it('does not crash on a branch-set fingerprint cache hit (same commits, same branch)', async () => {
    // First mount populates the cache.
    commitStore.setData(makeGraphData([
      makeCommit('h1', 'first'),
      makeCommit('h2', 'second', ['h1']),
    ]));
    // currentBranch is a getter — set it by adding a current branch to the list.
    branchStore.branches = [
      { name: 'main', current: true, remote: undefined, upstream: undefined, ahead: 0, behind: 0, hash: 'h2' },
    ];

    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelectorAll('.commit-row').length).toBe(2);

    // Re-render with the SAME data — the fingerprint must match, no errors.
    cleanup();
    const { container: c2 } = renderCommitGraph();
    await tick();
    expect(c2.querySelectorAll('.commit-row').length).toBe(2);
  });
});

describe('CommitGraph graph line style', () => {
  it('masks connecting lines around every kind of node without painting over row backgrounds', async () => {
    const commits = ['default', 'head', 'merge', 'fold', 'unreachable', 'uncommitted'].map((kind, i) => makeCommit(`h${i}`, kind));
    const data = makeGraphData(commits);
    commitStore.setData({
      ...data,
      paths: [{ points: [{ x: 0, y: 0 }, { x: 0, y: commits.length - 1 }], color: 0 }],
      dots: [
        { ...data.dots![0], type: 'default' },
        { ...data.dots![1], type: 'head' },
        { ...data.dots![2], type: 'merge' },
        { ...data.dots![3], type: 'merge', fold: 'expanded' },
        { ...data.dots![4], unreachable: true },
        { ...data.dots![5], uncommitted: true },
      ],
    });
    const { container } = renderCommitGraph();
    await tick();

    const mask = container.querySelector<SVGMaskElement>('.graph-lines mask')!;
    const holes = [...mask.querySelectorAll<SVGCircleElement>('circle')];
    const nodes = [...container.querySelectorAll<SVGCircleElement>('.graph-lines > circle')];
    expect(container.querySelector('.graph-lines .graph-rails path')).not.toBeNull();
    expect(container.querySelector('.graph-lines .graph-rails')!.getAttribute('mask')).toBe(`url(#${mask.id})`);
    expect(holes).toHaveLength(commits.length);
    for (const hole of holes) {
      const circlesAtCenter = nodes.filter(
        node => node.getAttribute('cx') === hole.getAttribute('cx') && node.getAttribute('cy') === hole.getAttribute('cy'),
      );
      expect(circlesAtCenter.length).toBeGreaterThan(0);
      const outerRadius = Math.max(...circlesAtCenter.map(
        node => Number(node.getAttribute('r')) + Number(node.getAttribute('stroke-width') ?? 0) / 2,
      ));
      expect(hole.getAttribute('fill')).toBe('black');
      expect(Number(hole.getAttribute('r'))).toBeGreaterThan(outerRadius);
    }
  });

  it('renders straight right-angled elbows (L only, no Q/C) when graphStyle is angular', async () => {
    uiStore.graphStyle = 'angular';
    commitStore.setData(makeStyledGraphData());
    const { container } = renderCommitGraph();
    await tick();

    const ds = renderedPathDs(container);
    expect(ds.length).toBeGreaterThan(0);
    // Right turn bends at the start row; mid-path left shift steps between rows.
    expect(ds).toContain('M -2.1 0 L 23.1 0 L 23.1 30 L 23.1 45 L -2.1 45 L -2.1 60 L -2.1 90');
    // Final left turn goes down its own lane first, then across at the end row.
    expect(ds).toContain('M 10.5 0 L 10.5 30 L -2.1 30');
    // Merge link bends at its control point.
    expect(ds).toContain('M 0 0 L 1.05 0 L 1.05 30');
    for (const d of ds) {
      expect(d).toContain('L');
      expect(d).not.toContain('Q');
      expect(d).not.toContain('C');
    }
    for (const p of container.querySelectorAll('.graph-lines path')) {
      expect(p.getAttribute('stroke-linejoin')).toBe('miter');
    }
  });

  it('renders rounded Q/C beziers by default', async () => {
    commitStore.setData(makeStyledGraphData());
    const { container } = renderCommitGraph();
    await tick();

    const ds = renderedPathDs(container);
    expect(ds).toContain('M -2.1 0 Q 23.1 0, 23.1 30 C 23.1 49, -2.1 41, -2.1 60 L -2.1 90');
    expect(ds).toContain('M 10.5 0 Q 10.5 30, -2.1 30');
    expect(ds).toContain('M 0 0 Q 1.05 0, 1.05 30');
    expect(ds.some((d) => d.includes('Q'))).toBe(true);
    expect(ds.some((d) => d.includes('C'))).toBe(true);
    for (const p of container.querySelectorAll('.graph-lines path')) {
      // Rounded mode keeps the previous DOM exactly: no explicit linejoin.
      expect(p.getAttribute('stroke-linejoin')).toBeNull();
    }
  });

});

describe('CommitGraph avatar', () => {
  it('fades in a picture that comes later, but not one known as its row is drawn', async () => {
    const animate = vi.spyOn(Element.prototype, 'animate');
    try {
      const known = makeCommit('h1', 'known');
      const later = makeCommit('h2', 'later', ['h1']);
      known.author = { ...known.author, email: 'known@x.com' };
      later.author = { ...later.author, email: 'later@x.com' };
      avatarStore.receive('known@x.com', 'data:image/png;base64,AAAA');
      commitStore.setData(makeGraphData([known, later]));
      const { container } = renderCommitGraph();
      await tick();
      const faded = () => animate.mock.contexts.filter(el => (el as Element).matches('.avatar-sm'));
      expect(faded()).toHaveLength(0);
      avatarStore.receive('later@x.com', 'data:image/png;base64,BBBB');
      await tick();
      expect(faded()).toEqual([container.querySelectorAll('.avatar-sm')[1]]);
    } finally {
      animate.mockRestore();
    }
  });
});

describe('CommitGraph signature icon', () => {
  beforeEach(() => {
    uiStore.showSignatureStatus = true;
  });

  it('renders a signature icon for good, unverified and bad signatures', async () => {
    signatureStore.receive({ h1: 'good', h2: 'unverified', h3: 'bad' });
    commitStore.setData(makeGraphData([
      makeCommit('h1', 'signed'),
      makeCommit('h2', 'unknown key', ['h1']),
      makeCommit('h3', 'tampered', ['h2']),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelector('.sig-icon.sig-icon-bad')?.getAttribute('aria-label')).toBe('Invalid signature');
    expect(container.querySelector('.sig-icon.sig-icon-good')).toBeTruthy();
    expect(container.querySelector('.sig-icon.sig-icon-unverified')).toBeTruthy();
  });

  it('leaves room for the icons only once a commit has a signature', async () => {
    signatureStore.clear();
    signatureStore.receive({ h1: 'none' });
    commitStore.setData(makeGraphData([makeCommit('h1', 'unsigned')]));
    const { container } = renderCommitGraph();
    const width = () => parseFloat(container.querySelector<HTMLElement>('.commit-graph')!.style.getPropertyValue('--author-col-width'));
    await tick();
    const without = width();
    signatureStore.receive({ h2: 'good' });
    await tick();
    expect(width() - without).toBeCloseTo(11);
    signatureStore.clear();
    await tick();
    expect(width()).toBe(without);
  });

  it('keeps the place of the icon free in the rows without one', async () => {
    signatureStore.clear();
    signatureStore.receive({ h1: 'none', h2: 'none' });
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two', ['h1'])]));
    const { container } = renderCommitGraph();
    await tick();
    const inEachRow = () => [...container.querySelectorAll('.commit-row .col-author')].map(cell => cell.querySelectorAll('.sig-icon, .sig-room').length);
    expect(inEachRow()).toEqual([0, 0]);
    signatureStore.receive({ h2: 'good' });
    await tick();
    expect(inEachRow()).toEqual([1, 1]);
    expect(container.querySelectorAll('.sig-room')).toHaveLength(1);
    signatureStore.clear();
  });

  it('fades in an icon that comes later, but not one known as its row is drawn', async () => {
    const animate = vi.spyOn(Element.prototype, 'animate');
    try {
      signatureStore.receive({ h1: 'good' });
      commitStore.setData(makeGraphData([makeCommit('h1', 'known'), makeCommit('h2', 'later', ['h1'])]));
      const { container } = renderCommitGraph();
      await tick();
      const faded = () => animate.mock.contexts.filter(el => (el as Element).matches('.sig-icon'));
      expect(container.querySelectorAll('.sig-icon')).toHaveLength(1);
      expect(faded()).toHaveLength(0);
      signatureStore.receive({ h2: 'unverified' });
      await tick();
      await Promise.resolve();
      expect(new Set(faded())).toEqual(new Set([container.querySelector('.sig-icon-unverified')]));
    } finally {
      animate.mockRestore();
    }
  });

  it('omits the icon for "none" and unknown hashes', async () => {
    signatureStore.receive({ h1: 'none' });
    commitStore.setData(makeGraphData([
      makeCommit('h1', 'unsigned'),
      makeCommit('h2', 'not yet known', ['h1']),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelector('.sig-icon')).toBeFalsy();
  });

  it('requests statuses for rendered rows in one batch', async () => {
    vi.useFakeTimers();
    try {
      globalThis.__postedMessages = [];
      commitStore.setData(makeGraphData([
        makeCommit('h1', 'one'),
        makeCommit('h2', 'two', ['h1']),
      ]));
      renderCommitGraph();
      await tick();
      vi.advanceTimersByTime(100);
      const reqs = globalThis.__postedMessages
        .map(m => m.data as { type: string; payload: { hashes: string[] } })
        .filter(m => m.type === 'getSignatureStatuses');
      expect(reqs).toHaveLength(1);
      expect([...reqs[0].payload.hashes].sort()).toEqual(['h1', 'h2']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders no icon and requests nothing when the setting is off', async () => {
    vi.useFakeTimers();
    try {
      uiStore.showSignatureStatus = false;
      signatureStore.receive({ h1: 'good' });
      globalThis.__postedMessages = [];
      commitStore.setData(makeGraphData([makeCommit('h1', 'signed'), makeCommit('h2', 'x', ['h1'])]));
      const { container } = renderCommitGraph();
      await tick();
      vi.advanceTimersByTime(100);
      expect(container.querySelector('.sig-icon')).toBeFalsy();
      expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'getSignatureStatuses')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows "Interactive Rebase selected commits" for a contiguous chain on a non-current branch', async () => {
    const head = makeCommit('h1', 'main tip');
    head.refs = [{ type: 'head', name: 'main' }];
    const f1 = makeCommit('f1', 'feature 1', ['h1']);
    const f2 = makeCommit('f2', 'feature 2', ['f1']);
    f2.refs = [{ type: 'branch', name: 'feature' }];
    commitStore.setData(makeGraphData([f2, f1, head]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h1' },
      { name: 'feature', current: false, ahead: 0, behind: 0, hash: 'f2' },
    ];
    uiStore.multiSelectArmed = true;
    uiStore.selectedCommitHashes = ['f1', 'f2'];

    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0]; // f2 row
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();

    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^interactive rebase \d+ commits$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();

    uiStore.exitMultiSelect();
  });

  it('keeps the right-clicked commit outlined while a context-menu modal is open, then clears it on close', async () => {
    // Regression: opening a modal from the context menu (e.g. New Branch, which
    // is managed by modalStore and rendered in App.svelte) used to clear the
    // row outline immediately — reset kept it, these did not. The outline must
    // persist while any follow-up modal is open and drop once it closes.
    commitStore.setData(makeGraphData([
      makeCommit('h1', 'first'),
      makeCommit('h2', 'second', ['h1']),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0];
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    expect(container.querySelector('.commit-row.highlighted')).toBeTruthy();

    const item = Array.from(container.querySelectorAll<HTMLElement>('.menu-item'))
      .find(el => (el.textContent ?? '').trim() === 'New Branch');
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();

    expect(modalStore.createBranch.show).toBe(true);
    expect(container.querySelector('.commit-row.highlighted')).toBeTruthy();

    modalStore.closeCreateBranch();
    await tick();
    expect(container.querySelector('.commit-row.highlighted')).toBeFalsy();
  });

  it('keeps the right-clicked commit outlined when opening interactive rebase from the single-commit menu', async () => {
    // Regression: interactiveRebaseBase is only mirrored into modalStore via an
    // $effect, which runs after the synchronous menu onClose. The outline used
    // to clear because anyModalOpen still read false at that point.
    const c1 = makeCommit('h1', 'first');
    const c2 = makeCommit('h2', 'second', ['h1']);
    c2.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([c2, c1]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h2' }];
    uiStore.interactiveRebaseMode = 'ui';

    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[1]; // h1 row
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    expect(container.querySelector('.commit-row.highlighted')).toBeTruthy();

    const item = Array.from(container.querySelectorAll<HTMLElement>('.menu-item'))
      .find(el => /^interactively rebase .* to here$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();

    expect(container.querySelector('.commit-row.highlighted')).toBeTruthy();

    uiStore.exitMultiSelect();
  });

  it('keeps the multi-selection armed after opening the interactive rebase modal (GUI mode)', async () => {
    // Regression: clicking "Interactive Rebase selected commits" used to clear
    // the selection the moment the modal opened. Like squash/cherry-pick, the
    // selection must persist while the modal is open.
    const base = makeCommit('m0', 'base');
    const c1 = makeCommit('c1', 'commit 1', ['m0']);
    const c2 = makeCommit('c2', 'commit 2', ['c1']);
    c2.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([c2, c1, base]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'c2' },
    ];
    uiStore.interactiveRebaseMode = 'ui';
    uiStore.multiSelectArmed = true;
    uiStore.selectedCommitHashes = ['c1', 'c2'];

    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0]; // c2 row
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();

    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^interactive rebase \d+ commits$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();

    expect(uiStore.multiSelectArmed).toBe(true);
    expect(uiStore.selectedCommitHashes).toEqual(['c1', 'c2']);

    uiStore.exitMultiSelect();
  });

  it('selection rebase on the current branch opens the editor directly even when dirty (#131)', async () => {
    // The editor itself warns about uncommitted changes and offers autostash,
    // so the stash/discard pre-prompt is no longer shown on this path.
    const base = makeCommit('m0', 'base');
    const c1 = makeCommit('c1', 'commit 1', ['m0']);
    const c2 = makeCommit('c2', 'commit 2', ['c1']);
    c2.refs = [{ type: 'head', name: 'main' }];
    const dirtyRow = makeCommit('UNCOMMITTED', 'Uncommitted changes', ['c2']);
    commitStore.setData(makeGraphData([dirtyRow, c2, c1, base]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'c2' },
    ];
    uiStore.interactiveRebaseMode = 'ui';
    uiStore.multiSelectArmed = true;
    uiStore.selectedCommitHashes = ['c1', 'c2'];

    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[1]; // c2 row
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();

    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^interactive rebase \d+ commits$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();

    const titles = Array.from(container.ownerDocument.querySelectorAll('.modal-title, .modal-header'))
      .map(el => (el.textContent ?? '').trim());
    expect(titles.some(t => /interactive rebase/i.test(t))).toBe(true);
    expect(titles.some(t => /uncommitted changes/i.test(t))).toBe(false);

    uiStore.exitMultiSelect();
  });

  it('resolves candidate branches when BranchInfo.hash is abbreviated (not the full commit hash)', async () => {
    // Regression: branch tips come from git as %(objectname:short), but the
    // commits are looked up by the full hash. The menu item must still appear.
    const head = makeCommit('mainfull1234', 'main tip');
    head.refs = [{ type: 'head', name: 'main' }];
    const f1 = makeCommit('feat1full5678', 'feature 1', ['mainfull1234']);
    const f2 = makeCommit('feat2full9012', 'feature 2', ['feat1full5678']);
    f2.refs = [{ type: 'branch', name: 'feature' }];
    commitStore.setData(makeGraphData([f2, f1, head]));
    // abbreviated tips (commit.abbreviatedHash === hash.slice(0,7)), which differ
    // from the full commit hashes.
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'mainful' },
      { name: 'feature', current: false, ahead: 0, behind: 0, hash: 'feat2fu' },
    ];
    uiStore.multiSelectArmed = true;
    uiStore.selectedCommitHashes = ['feat1full5678', 'feat2full9012'];

    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0]; // f2 row
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();

    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^interactive rebase \d+ commits$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();

    uiStore.exitMultiSelect();
  });
});

describe('CommitGraph avatars', () => {
  it('renders the author avatar by default', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'first')]));
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelector('img.avatar-sm')).toBeTruthy();
    expect(container.querySelector('.author-name')?.textContent).toBe('A');
  });

  it('hides the avatar and still shows the author name when avatars are off', async () => {
    avatarStore.setMode('off');
    globalThis.__postedMessages = [];
    commitStore.setData(makeGraphData([makeCommit('h1', 'first')]));
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelector('img.avatar-sm')).toBeFalsy();
    expect(container.querySelector('.author-name')?.textContent).toBe('A');
    expect(
      globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'getAvatars')
    ).toBe(false);
  });
});

describe('CommitGraph message body', () => {
  afterEach(() => { uiStore.showCommitBody = false; });

  it('follows the subject only with its setting on, and only where there is one', async () => {
    commitStore.setData(makeGraphData([{ ...makeCommit('h1', 'first'), body: 'Why it is **so**.' }, makeCommit('h2', 'second')]));
    const { container } = renderCommitGraph();
    await tick();
    const bodies = () => [...container.querySelectorAll('.commit-subject + .commit-body')].map(b => b.textContent);
    expect(bodies()).toEqual([]);
    uiStore.showCommitBody = true;
    await tick();
    expect(bodies()).toEqual(['Why it is so.']);
  });
});

describe('CommitGraph ref badges', () => {
  afterEach(() => { branchStore.branches = []; branchStore.remotes = []; });

  it('names the remote of a remote branch only while there are several', async () => {
    const tip = makeCommit('h1', 'first');
    tip.refs = [{ type: 'remote-branch', name: 'fix', remote: 'origin' }];
    commitStore.setData(makeGraphData([tip]));
    const remote = (name: string) => ({ name, fetchUrl: '', pushUrl: '' });
    branchStore.remotes = [remote('origin')];
    const { container } = renderCommitGraph();
    await tick();
    const label = () => container.querySelector('.ref-badge .ref-name')?.textContent;
    expect(label()).toBe('fix');
    branchStore.remotes = [remote('origin'), remote('upstream')];
    await tick();
    expect(label()).toBe('origin/fix');
  });

  it("draws a tracked upstream on the same commit as the local badge's cloud mark", async () => {
    const tip = makeCommit('h1', 'first');
    tip.refs = [
      { type: 'remote-branch', name: 'main', remote: 'origin' },
      { type: 'branch', name: 'main' },
      { type: 'tag', name: 'v1' },
    ];
    commitStore.setData(makeGraphData([tip]));
    branchStore.branches = [{ name: 'main', current: false, upstream: 'origin/main', ahead: 0, behind: 0, hash: 'h1' }];
    const { container } = renderCommitGraph();
    await tick();
    const labels = Array.from(container.querySelectorAll('.ref-badge')).map(b => b.textContent?.trim());
    expect(labels).toEqual(['main', 'v1']);
    expect([...container.querySelectorAll('.ref-badge')].map(b => b.querySelectorAll('.codicon-git-branch + .codicon-cloud').length)).toEqual([1, 0]);
  });
});
