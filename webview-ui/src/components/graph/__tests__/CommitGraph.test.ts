import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/svelte';
import { tick, type ComponentProps } from 'svelte';
import CommitGraph from '../CommitGraph.svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { signatureStore } from '../../../lib/stores/signatures.svelte';
import { avatarStore } from '../../../lib/stores/avatars.svelte';
import { modalStore } from '../../../lib/stores/modals.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import type { Commit, CommitGraphData } from '../../../lib/types';
import { postFromHost, settle, answerDirty } from '../../../__tests__/host-reply';
import { UNCOMMITTED_HASH } from '../../../../../src/git/uncommitted';

function renderCommitGraph(props: Partial<ComponentProps<typeof CommitGraph>> = {}) {
  return render(CommitGraph, { onLoadMore: () => {}, ...props });
}

function makeCommit(hash: string, subject: string, parents: string[] = []): Commit {
  return {
    hash,
    abbreviatedHash: hash.slice(0, 7),
    author: { name: 'A', email: 'a@x.com', date: '2024-01-01T00:00:00+00:00' },
    committer: { name: 'A', email: 'a@x.com', date: '2024-01-01T00:00:00+00:00' },
    subject,
    body: '',
    parents,
    refs: [],
  };
}

function makeGraphData(commits: Commit[]): CommitGraphData {
  return {
    commits,
    paths: [],
    links: [],
    dots: commits.map((_, i) => ({ center: { x: 0, y: i }, color: 0, type: 'default' as const })),
    commitLeftMargin: commits.map(() => 24),
    hasMore: false,
    currentLimit: 1000,
  };
}

// Multi-lane data: one path that moves right, back left (cubic), then straight,
// one path whose final turn is left (quadratic), plus one merge link. Exercises
// every branch of the geometry builder.
function makeStyledGraphData(): CommitGraphData {
  const commits = [
    makeCommit('h1', 'first'),
    makeCommit('h2', 'second', ['h1']),
    makeCommit('h3', 'third', ['h2']),
  ];
  return {
    commits,
    paths: [
      { points: [{ x: 0, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }], color: 0 },
      { points: [{ x: 1, y: 0 }, { x: 0, y: 1 }], color: 0 },
    ],
    links: [
      { start: { x: 0, y: 0 }, control: { x: 1, y: 0 }, end: { x: 1, y: 1 }, color: 0 },
    ],
    dots: commits.map((_, i) => ({ center: { x: 0, y: i }, color: 0, type: 'default' as const })),
    commitLeftMargin: commits.map(() => 24),
    hasMore: false,
    currentLimit: 1000,
  };
}

function renderedPathDs(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<SVGPathElement>('.graph-lines path')).map(
    (p) => p.getAttribute('d') ?? '',
  );
}

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});


// A real double-click: the browser sends two clicks (detail 1, then 2) before
// the dblclick event.
async function doubleClick(el: HTMLElement) {
  await fireEvent.click(el, { detail: 1 });
  await fireEvent.click(el, { detail: 2 });
  await fireEvent.dblClick(el, { detail: 2 });
}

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

  it('labels the UNCOMMITTED row with its staged and unstaged counts', async () => {
    commitStore.setData(makeGraphData([
      { ...makeCommit('UNCOMMITTED', 'Uncommitted changes'), uncommitted: { staged: 2, unstaged: 3 } },
      makeCommit('h1', 'first'),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[0];
    expect(row.textContent).toContain('Uncommitted (2 staged, 3 unstaged)');
  });

  it('clicking the UNCOMMITTED row opens the SCM view instead of selecting it', async () => {
    commitStore.setData(makeGraphData([
      makeCommit('UNCOMMITTED', 'Uncommitted changes'),
      makeCommit('h1', 'first'),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    await fireEvent.click(rows[0]);
    await tick();
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'openScmView')).toBe(true);
    expect(uiStore.selectedCommitHash).toBeNull();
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

  describe('Push up to here', () => {
    // h3 (HEAD) → h2 → h1 (origin/main): h3 and h2 are unpushed.
    function setupAhead() {
      const h3 = makeCommit('h3', 'third', ['h2']);
      h3.refs = [{ type: 'head', name: 'main' }];
      const h1 = makeCommit('h1', 'first');
      h1.refs = [{ type: 'remote-branch', name: 'main', remote: 'origin' }];
      commitStore.setData(makeGraphData([h3, makeCommit('h2', 'second', ['h1']), h1]));
      branchStore.branches = [{ name: 'main', current: true, upstream: 'origin/main', ahead: 2, behind: 0, hash: 'h3' }];
      branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    }
    async function menuItem(container: HTMLElement, rowIndex: number) {
      await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[rowIndex], { clientX: 10, clientY: 10 });
      await tick();
      return Array.from(container.querySelectorAll<HTMLElement>('*'))
        .find(el => el.children.length === 0 && /^push 'main' up to here$/i.test((el.textContent ?? '').trim()));
    }
    afterEach(() => { branchStore.remotes = []; });

    it('on an unpushed commit below HEAD, opens the push modal for that commit', async () => {
      setupAhead();
      const { container } = renderCommitGraph();
      await tick();
      const item = await menuItem(container, 1);
      expect(item).toBeTruthy();
      await fireEvent.click(item!);
      expect(modalStore.push.show).toBe(true);
      expect(modalStore.push.commit).toEqual({ hash: 'h2', abbreviatedHash: 'h2', subject: 'second' });
    });

    it('on HEAD, opens the plain push modal (whole branch)', async () => {
      setupAhead();
      const { container } = renderCommitGraph();
      await tick();
      const item = await menuItem(container, 0);
      expect(item).toBeTruthy();
      await fireEvent.click(item!);
      expect(modalStore.push.show).toBe(true);
      expect(modalStore.push.commit).toBeNull();
    });

    it('is not offered on an already pushed commit', async () => {
      setupAhead();
      const { container } = renderCommitGraph();
      await tick();
      expect(await menuItem(container, 2)).toBeUndefined();
    });
  });

  describe('reflog-only commit menu (#64)', () => {
    // h3 (HEAD) → h1; h2 is a reflog-only commit off h1.
    function setup(unreachable: boolean) {
      const h3 = makeCommit('h3', 'third', ['h1']);
      h3.refs = [{ type: 'head', name: 'main' }];
      const h2 = makeCommit('h2', 'lost', ['h1']);
      if (unreachable) h2.unreachable = true;
      commitStore.setData(makeGraphData([h3, h2, makeCommit('h1', 'first')]));
      branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h3' }];
    }
    async function menuLabels(container: HTMLElement, rowIndex: number) {
      await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[rowIndex], { clientX: 10, clientY: 10 });
      await tick();
      return Array.from(container.querySelectorAll<HTMLElement>('*'))
        .filter(el => el.children.length === 0)
        .map(el => (el.textContent ?? '').trim().toLowerCase());
    }

    it('hides interactive rebase, revert and bisect, keeps recovery actions', async () => {
      setup(true);
      const { container } = renderCommitGraph();
      await tick();
      const labels = await menuLabels(container, 1);
      expect(labels.some(l => l.startsWith('interactively rebase'))).toBe(false);
      expect(labels).not.toContain('revert');
      expect(labels.some(l => l.includes('bisect'))).toBe(false);
      expect(labels.some(l => l === 'new branch')).toBe(true);
      expect(labels.some(l => l.startsWith('reset'))).toBe(true);
      expect(labels).toContain('cherry-pick');
    });

    it('still offers interactive rebase and bisect on the same commit when it is reachable', async () => {
      setup(false);
      const { container } = renderCommitGraph();
      await tick();
      const labels = await menuLabels(container, 1);
      expect(labels.some(l => l.startsWith('interactively rebase'))).toBe(true);
      expect(labels.some(l => l.includes('bisect'))).toBe(true);
      // Revert still not: h2 is off h1, not an ancestor of HEAD (h3).
      expect(labels).not.toContain('revert');
    });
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

  describe('menu items that would do nothing on HEAD history', () => {
    // feature (f1) is off h1; main (h2, HEAD) → h1, which also carries the merged branch `done`.
    function setup() {
      const feature = makeCommit('f1', 'feature work', ['h1']);
      feature.refs = [{ type: 'branch', name: 'feature' }];
      const head = makeCommit('h2', 'latest', ['h1']);
      head.refs = [{ type: 'head', name: 'main' }];
      const base = makeCommit('h1', 'first');
      base.refs = [{ type: 'branch', name: 'done' }, { type: 'tag', name: 'v1' }];
      commitStore.setData(makeGraphData([feature, head, base]));
      branchStore.branches = [
        { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h2' },
        { name: 'feature', current: false, ahead: 0, behind: 0, hash: 'f1' },
        { name: 'done', current: false, ahead: 0, behind: 0, hash: 'h1' },
      ];
    }
    // Submenus render only when opened: `submenu` names the ref to open.
    async function menuLabels(container: HTMLElement, index: number, submenu?: string) {
      await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[index], { clientX: 10, clientY: 10 });
      await tick();
      if (submenu) {
        const trigger = Array.from(container.querySelectorAll<HTMLElement>('.has-children'))
          .find(el => (el.textContent ?? '').trim() === submenu)!;
        await fireEvent.click(trigger);
        await tick();
        expect(container.querySelector('.submenu')).toBeTruthy();
      }
      return Array.from(container.querySelectorAll<HTMLElement>('*'))
        .filter(el => el.children.length === 0)
        .map(el => (el.textContent ?? '').trim());
    }

    it('HEAD: no Interactive Rebase to Here, no Cherry-pick, no checkout/delete of the current branch', async () => {
      setup();
      const { container } = renderCommitGraph();
      await tick();
      const labels = await menuLabels(container, 1, 'main');
      expect(labels.some(l => /^Interactively Rebase .* to Here$/.test(l))).toBe(false);
      expect(labels).not.toContain('Cherry-pick');
      // The branch submenu: the commit's own Checkout stays in the main menu.
      const submenu = Array.from(container.querySelector('.submenu')!.querySelectorAll<HTMLElement>('*'))
        .filter(el => el.children.length === 0).map(el => (el.textContent ?? '').trim());
      expect(submenu).not.toContain('Checkout');
      expect(labels).not.toContain('Delete Branch');
      expect(labels).toContain('Rename Branch');
    });

    it('an ancestor of HEAD: no Cherry-pick and no Merge into the current branch', async () => {
      setup();
      const { container } = renderCommitGraph();
      await tick();
      const labels = await menuLabels(container, 2, 'done');
      expect(labels).toContain('Checkout'); // the merged branch can still be checked out
      expect(labels).not.toContain('Cherry-pick');
      expect(labels.some(l => l.startsWith('Merge into'))).toBe(false);
      expect(labels).toContain('Revert');
    });

    it('a commit on another branch: Cherry-pick and Merge are offered', async () => {
      setup();
      const { container } = renderCommitGraph();
      await tick();
      const labels = await menuLabels(container, 0, 'feature');
      expect(labels).toContain('Delete Branch');
      expect(labels.filter(l => l.startsWith('Merge into'))).toHaveLength(2); // submenu + body
      expect(labels).toContain('Cherry-pick');
    });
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
  it('renders straight right-angled elbows (L only, no Q/C) when graphStyle is angular', async () => {
    uiStore.graphStyle = 'angular';
    commitStore.setData(makeStyledGraphData());
    const { container } = renderCommitGraph();
    await tick();

    const ds = renderedPathDs(container);
    expect(ds.length).toBeGreaterThan(0);
    // Right turn bends at the start row; mid-path left shift steps between rows.
    expect(ds).toContain('M 0 0 L 2.1 0 L 2.1 30 L 2.1 45 L 0 45 L 0 60 L 0 90');
    // Final left turn goes down its own lane first, then across at the end row.
    expect(ds).toContain('M 1.05 0 L 1.05 30 L 0 30');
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
    expect(ds).toContain('M 0 0 Q 2.1 0, 2.1 30 C 2.1 49, 0 41, 0 60 L 0 90');
    expect(ds).toContain('M 1.05 0 Q 1.05 30, 0 30');
    expect(ds).toContain('M 0 0 Q 1.05 0, 1.05 30');
    expect(ds.some((d) => d.includes('Q'))).toBe(true);
    expect(ds.some((d) => d.includes('C'))).toBe(true);
    for (const p of container.querySelectorAll('.graph-lines path')) {
      // Rounded mode keeps the previous DOM exactly: no explicit linejoin.
      expect(p.getAttribute('stroke-linejoin')).toBeNull();
    }
  });

});

describe('CommitGraph signature icon', () => {
  beforeEach(() => {
    uiStore.showSignatureStatus = true;
  });

  it('renders a signature icon for good/unverified commits', async () => {
    signatureStore.receive({ h1: 'good', h2: 'unverified' });
    commitStore.setData(makeGraphData([
      makeCommit('h1', 'signed'),
      makeCommit('h2', 'tampered', ['h1']),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    expect(container.querySelector('.sig-icon.sig-icon-good')).toBeTruthy();
    expect(container.querySelector('.sig-icon.sig-icon-unverified')).toBeTruthy();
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
    // Regression: branch tips come from git as %(objectname:short), but commitMap
    // is keyed by the full hash. The menu item must still appear.
    const head = makeCommit('mainfull1234', 'main tip');
    head.refs = [{ type: 'head', name: 'main' }];
    const f1 = makeCommit('feat1full5678', 'feature 1', ['mainfull1234']);
    const f2 = makeCommit('feat2full9012', 'feature 2', ['feat1full5678']);
    f2.refs = [{ type: 'branch', name: 'feature' }];
    commitStore.setData(makeGraphData([f2, f1, head]));
    // abbreviated tips (commit.abbreviatedHash === hash.slice(0,7)), which differ
    // from the full commit hashes the commitMap is keyed by.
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
    // Same request as the "Load more" button: currentLimit + loadMoreCount.
    expect(onLoadMore).toHaveBeenCalledWith(150);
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
    expect(graph.scrollTop).toBe(50 * 30 - 400 / 2 + 30 / 2);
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
    expect(graph.scrollTop).toBe(9 * 30 - (300 - 33) / 2 + 30 / 2);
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
    expect(graph.scrollTop).toBe(50 * 30 - 300 / 2 + 30 / 2);
  });
});


// #75: "Checkout Commit" always checks out the commit itself (detached HEAD),
// ignoring any branch at it; the branch submenus / label double-click cover
// branch checkout. Only a dirty working tree asks for confirmation.
describe('Checkout Commit context menu (#75)', () => {
  const HASH = 'a'.repeat(40);

  function setupBranchedCommit() {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const target = makeCommit(HASH, 'older');
    target.refs = [
      { type: 'branch', name: 'feature' },
      { type: 'remote-branch', name: 'main', remote: 'origin' },
    ];
    commitStore.setData(makeGraphData([head, target]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 1, behind: 0, hash: head.hash, upstream: 'origin/main' },
      { name: 'feature', current: false, ahead: 0, behind: 2, hash: HASH, upstream: 'origin/feature' },
    ];
  }

  async function clickCheckoutCommit(container: HTMLElement) {
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[1];
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^checkout$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    globalThis.__postedMessages = [];
    await fireEvent.click(item!);
    await tick();
  }

  function checkoutMessages() {
    return globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: Record<string, unknown> })
      .filter(m => m.type === 'checkout');
  }

  it('checks out the commit hash directly on a clean tree, ignoring branches at it', async () => {
    setupBranchedCommit();
    const { container } = renderCommitGraph();
    await tick();
    await clickCheckoutCommit(container);
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: HASH, pullAfter: false } }]);
    expect(document.querySelector('.modal-warning')).toBeNull();
  });

  it('asks for confirmation only when the tree is dirty, then checks out the hash', async () => {
    setupBranchedCommit();
    const { container } = renderCommitGraph();
    await tick();
    await clickCheckoutCommit(container);
    await answerDirty(true);
    expect(checkoutMessages()).toEqual([]);
    // The modal does its own dirty check on mount.
    await answerDirty(true);
    const modal = document.querySelector<HTMLElement>('.modal')!;
    expect(modal.textContent).toMatch(/detached HEAD/i);
    expect(modal.textContent).not.toMatch(/origin\/main|feature/);
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    await tick();
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: HASH, pullAfter: false, localChanges: 'keep' } }]);
  });

  it('double-clicking a commit without branches checks it out directly on a clean tree', async () => {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([head, makeCommit(HASH, 'older')]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    await doubleClick(container.querySelectorAll<HTMLElement>('.commit-row')[1]);
    await tick();
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: HASH, pullAfter: false } }]);
    expect(document.querySelector('.modal')).toBeNull();
  });

  function setupStash() {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const stash = makeCommit(HASH, 'WIP on main');
    stash.refs = [{ type: 'stash', name: 'stash@{0}' }];
    commitStore.setData(makeGraphData([head, stash]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
  }

  it('double-clicking a stash row selects it and checks nothing out', async () => {
    setupStash();
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    await doubleClick(container.querySelectorAll<HTMLElement>('.commit-row')[1]);
    await tick();
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([]);
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'checkDirty')).toBe(false);
    expect(uiStore.selectedCommitHash).toBe(HASH);
  });

  it('a stash badge acts as its row: a click selects it, a double-click checks nothing out', async () => {
    setupStash();
    const { container } = renderCommitGraph();
    await tick();
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('stash@{0}'))!;
    globalThis.__postedMessages = [];
    await doubleClick(badge);
    await tick();
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([]);
    expect(uiStore.selectedCommitHash).toBe(HASH);
    await fireEvent.keyDown(badge, { key: 'Enter' });
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([]);
  });

  it('double-clicking a tag label checks out the tag directly on a clean tree', async () => {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const tagged = makeCommit(HASH, 'older');
    tagged.refs = [{ type: 'tag', name: 'v1.0' }];
    commitStore.setData(makeGraphData([head, tagged]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
    const { container } = renderCommitGraph();
    await tick();
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('v1.0'))!;
    globalThis.__postedMessages = [];
    await fireEvent.dblClick(badge);
    await tick();
    await answerDirty(false);
    // By its full ref: `git checkout v1.0` would pick a branch named v1.0.
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: 'refs/tags/v1.0', pullAfter: false } }]);
    expect(document.querySelector('.modal')).toBeNull();
  });

  it('double-clicking a tag label asks for confirmation when the tree is dirty', async () => {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const tagged = makeCommit(HASH, 'older');
    tagged.refs = [{ type: 'tag', name: 'v1.0' }];
    commitStore.setData(makeGraphData([head, tagged]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
    const { container } = renderCommitGraph();
    await tick();
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('v1.0'))!;
    globalThis.__postedMessages = [];
    await fireEvent.dblClick(badge);
    await tick();
    await answerDirty(true);
    expect(checkoutMessages()).toEqual([]);
    expect(document.querySelector('.modal')?.textContent).toMatch(/detached HEAD/i);
  });
});

describe('CommitGraph simplify and collapsible merges (#95)', () => {
  const M = 'm'.repeat(40);
  const P = 'p'.repeat(40);

  function setupMerge(fold: 'collapsed' | 'expanded') {
    const data = makeGraphData([makeCommit(M, 'Merge feature', [P]), makeCommit(P, 'base')]);
    data.dots![0] = { ...data.dots![0], type: 'merge', fold };
    if (fold === 'collapsed') {
      data.collapsedCount = { [M]: 2 };
    }
    commitStore.setData(data);
  }

  function posted(type: string) {
    return globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: Record<string, unknown> })
      .filter(m => m.type === type);
  }

  beforeEach(() => { globalThis.__postedMessages = []; });

  it('current-branch dimming walks across hidden commits via graphParents', async () => {
    const head = makeCommit('a', 'head', ['b']);
    head.refs = [{ type: 'head', name: 'main' }];
    const below = makeCommit('d', 'below');
    commitStore.setData({ ...makeGraphData([head, below]), graphParents: { a: ['d'] }, simplifiedCount: { a: 1 } });
    const { container } = renderCommitGraph();
    await tick();
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    expect(rows[1].classList.contains('other-branch')).toBe(false);
  });

  it('shows +N on a commit above a Simplify-hidden run, with no fold control', async () => {
    commitStore.setData({ ...makeGraphData([makeCommit('a', 'a', ['b']), makeCommit('b', 'b')]), simplifiedCount: { a: 3 } });
    const { container } = renderCommitGraph();
    await tick();
    const count = container.querySelector<HTMLElement>('.fold-count')!;
    expect(count.textContent?.trim()).toBe('+3');
    expect(count.getAttribute('aria-label')).toBe('3 commits hidden');
    expect(container.querySelector('.fold-hit')).toBeNull();
    expect(container.querySelector('svg.graph-lines path[stroke-dasharray]')).toBeNull();
  });

  it('merges fold and Simplify counts into one badge', async () => {
    setupMerge('collapsed');
    commitStore.simplifiedCount = { [M]: 3 };
    const { container } = renderCommitGraph();
    await tick();
    const counts = container.querySelectorAll<HTMLElement>('.fold-count');
    expect(counts).toHaveLength(1);
    expect(counts[0].textContent?.trim()).toBe('+5');
    expect(counts[0].getAttribute('aria-label')).toBe('5 commits hidden (2 in merge, 3 by Simplify)');
  });

  it('renders a fold hit button only for dots with fold', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    const hits = container.querySelectorAll<HTMLButtonElement>('.fold-hit');
    expect(hits).toHaveLength(1);
    expect(hits[0].getAttribute('aria-label')).toBe('Collapse Merge');
    expect(container.querySelectorAll('svg.graph-lines .fold-chevron')).toHaveLength(1);
  });

  it('fold hit toggles without selecting the row', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    const outside = vi.fn();
    document.addEventListener('pointerdown', outside);
    const hit = container.querySelector<HTMLButtonElement>('.fold-hit')!;
    await fireEvent.pointerDown(hit);
    await fireEvent.click(hit);
    document.removeEventListener('pointerdown', outside);
    expect(outside).not.toHaveBeenCalled();
    expect(posted('setMergeCollapsed')).toEqual([{ type: 'setMergeCollapsed', payload: { hash: M, collapsed: true } }]);
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('collapsed merge shows +N with only the count in its label', async () => {
    setupMerge('collapsed');
    const { container } = renderCommitGraph();
    await tick();
    const count = container.querySelector<HTMLElement>('.fold-count')!;
    expect(count.textContent?.trim()).toBe('+2');
    expect(count.getAttribute('aria-label')).toBe('2 commits hidden');
    expect(container.querySelector('.fold-hit')!.getAttribute('aria-label')).toBe('Expand Merge');
  });

  it('ArrowLeft collapses and ArrowRight expands the selected merge; ignored in inputs', async () => {
    setupMerge('expanded');
    renderCommitGraph();
    uiStore.selectedCommitHash = M;
    await tick();
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(posted('setMergeCollapsed')).toHaveLength(0);
    await fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(posted('setMergeCollapsed').at(-1)!.payload).toEqual({ hash: M, collapsed: true });

    setupMerge('collapsed');
    await tick();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(posted('setMergeCollapsed')).toHaveLength(1);
    input.remove();
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(posted('setMergeCollapsed').at(-1)!.payload).toEqual({ hash: M, collapsed: false });
  });

  it('leaves plain arrows to the commit details while a file is selected there', async () => {
    setupMerge('expanded');
    renderCommitGraph();
    uiStore.selectedCommitHash = M;
    uiStore.commitFileSelected = true;
    await tick();
    try {
      await fireEvent.keyDown(window, { key: 'ArrowLeft' });
      expect(posted('setMergeCollapsed')).toHaveLength(0);
      await fireEvent.keyDown(window, { key: 'ArrowDown' });
      expect(uiStore.selectedCommitHash).toBe(M);
    } finally {
      uiStore.commitFileSelected = false;
    }
  });

  it('hides the fold menu items while a Show in Graph slice is pinned', async () => {
    setupMerge('expanded');
    uiStore.pinnedHash = M;
    const { container } = renderCommitGraph();
    await tick();
    await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[0], { clientX: 10, clientY: 10 });
    await tick();
    const labels = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .filter(el => el.children.length === 0)
      .map(el => (el.textContent ?? '').trim());
    expect(labels).not.toContain('Collapse All Merges');
    expect(labels).not.toContain('Collapse Merge');
    uiStore.pinnedHash = null;
  });

  it('right-clicking a fold marker opens that commit\'s menu', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    await fireEvent.contextMenu(container.querySelector<HTMLElement>('.fold-hit')!, { clientX: 10, clientY: 10 });
    await tick();
    const labels = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .filter(el => el.children.length === 0)
      .map(el => (el.textContent ?? '').trim());
    expect(labels).toContain('Collapse Merge');
  });

  async function menuLabels(container: HTMLElement, row = 0): Promise<string[]> {
    await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[row], { clientX: 10, clientY: 10 });
    await tick();
    return Array.from(container.querySelectorAll<HTMLElement>('*'))
      .filter(el => el.children.length === 0)
      .map(el => (el.textContent ?? '').trim());
  }

  it('offers only "Collapse All Merges" while a merge is expanded, in a merge group above Save Patch', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    expect(labels).toContain('Collapse Merge');
    expect(labels).not.toContain('Expand All Merges');
    const one = labels.indexOf('Collapse Merge');
    expect(labels.slice(one, one + 4)).toEqual(['Collapse Merge', 'Collapse All Merges', '', i18n.t('graph.savePatch')]);
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && (el.textContent ?? '').trim() === 'Collapse All Merges')!;
    await fireEvent.click(item);
    expect(posted('setAllMergesCollapsed')).toEqual([{ type: 'setAllMergesCollapsed', payload: { collapsed: true } }]);
  });

  it('offers only "Expand All Merges" when every shown merge is collapsed', async () => {
    setupMerge('collapsed');
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    expect(labels).toContain('Expand All Merges');
    expect(labels).not.toContain('Collapse All Merges');
  });

  it('offers both when some merges are open and others folded', async () => {
    const data = makeGraphData([
      makeCommit('m1', 'Merge one', ['m2']),
      makeCommit('m2', 'Merge two', ['b']),
      makeCommit('b', 'base'),
    ]);
    data.dots![0] = { ...data.dots![0], type: 'merge', fold: 'expanded' };
    data.dots![1] = { ...data.dots![1], type: 'merge', fold: 'collapsed' };
    data.collapsedCount = { m2: 1 };
    commitStore.setData(data);
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    const one = labels.indexOf('Collapse Merge');
    expect(labels.slice(one, one + 3)).toEqual(['Collapse Merge', 'Collapse All Merges', 'Expand All Merges']);
  });

  it('offers neither when no merge can be folded', async () => {
    commitStore.setData(makeGraphData([makeCommit('a', 'one', ['b']), makeCommit('b', 'two')]));
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    expect(labels).not.toContain('Expand All Merges');
    expect(labels).not.toContain('Collapse All Merges');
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

describe('CommitGraph ref badges', () => {
  afterEach(() => { branchStore.branches = []; });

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
    const labels = Array.from(container.querySelectorAll('.ref-badge:not(.badge-cloud-only)')).map(b => b.textContent?.trim());
    expect(labels).toEqual(['main', 'v1']);
    expect(container.querySelectorAll('.badge-cloud-only')).toHaveLength(1);
  });
});

describe('CommitGraph ref badge clicks (#117)', () => {
  beforeEach(() => {
    uiStore.exitMultiSelect();
    uiStore.selectedCommitHash = null;
  });

  function branchData() {
    const head = makeCommit('h1', 'first', ['h2']);
    head.refs = [{ type: 'branch', name: 'feature' }];
    const older = makeCommit('h2', 'second');
    older.refs = [{ type: 'tag', name: 'v1' }];
    return makeGraphData([head, older]);
  }

  async function renderGraph() {
    commitStore.setData(branchData());
    const { container } = renderCommitGraph();
    await tick();
    const badges = container.querySelectorAll<HTMLElement>('.ref-badge');
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    return { container, badges, rows };
  }

  it('a single click on a ref badge does not select the commit', async () => {
    const { badges } = await renderGraph();
    await fireEvent.click(badges[0]);
    await settle();
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('a slow double click on a ref badge does not flash-select and still checks out', async () => {
    const { badges } = await renderGraph();
    globalThis.__postedMessages = [];
    await fireEvent.click(badges[0]);
    await settle();
    await fireEvent.click(badges[0]);
    await fireEvent.dblClick(badges[0]);
    expect(uiStore.selectedCommitHash).toBeNull();
    expect(globalThis.__postedMessages.some((m) => (m.data as { type?: string }).type === 'checkDirty')).toBe(true);
  });

  it('clicking the commit row outside a badge still selects it', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[0]);
    await settle();
    expect(uiStore.selectedCommitHash).toBe('h1');
  });

  it('Ctrl/Cmd+click on a ref badge still reaches the row for multi-select', async () => {
    const { badges } = await renderGraph();
    await fireEvent.click(badges[0], { ctrlKey: true });
    await tick();
    expect(uiStore.selectedCommitHashes).toContain('h1');
  });

  it('a ref badge click picks the good commit while bisect is waiting for one', async () => {
    const { container, badges, rows } = await renderGraph();
    await fireEvent.contextMenu(rows[0], { clientX: 10, clientY: 10 });
    await tick();
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && (el.textContent ?? '').trim() === 'Bisect: Select as Bad');
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();
    globalThis.__postedMessages = [];
    await fireEvent.click(badges[1]);
    await tick();
    const start = globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: { bad?: string; good?: string } })
      .find(m => m.type === 'bisectStart');
    expect(start?.payload).toEqual({ bad: 'h1', good: 'h2' });
  });
});

describe('CommitGraph picking the good commit of a bisect', () => {
  it('ignores the uncommitted row and takes Enter on a commit', async () => {
    commitStore.setData(makeGraphData([
      makeCommit(UNCOMMITTED_HASH, 'Uncommitted changes'), makeCommit('h1', 'one', ['h2']), makeCommit('h2', 'two'),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    await fireEvent.contextMenu(rows[1], { clientX: 10, clientY: 10 });
    await tick();
    await fireEvent.click(Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && (el.textContent ?? '').trim() === 'Bisect: Select as Bad')!);
    await tick();
    globalThis.__postedMessages = [];
    await fireEvent.click(rows[0]);
    await fireEvent.keyDown(rows[0], { key: 'Enter' });
    expect(globalThis.__postedMessages).toEqual([]);
    await fireEvent.keyDown(rows[2], { key: 'Enter' });
    expect(globalThis.__postedMessages.map(m => m.data)).toEqual([{ type: 'bisectStart', payload: { bad: 'h1', good: 'h2' } }]);
  });
});

describe('CommitGraph row clicks and double-click checkout (#134)', () => {
  beforeEach(() => {
    uiStore.exitMultiSelect();
    uiStore.selectedCommitHash = null;
    globalThis.__postedMessages = [];
  });

  function graphData() {
    const head = makeCommit('h1', 'first', ['h2']);
    head.refs = [{ type: 'head', name: 'main' }];
    const older = makeCommit('h2', 'second');
    older.refs = [{ type: 'branch', name: 'feature' }];
    return makeGraphData([head, older]);
  }

  async function renderGraph() {
    commitStore.setData(graphData());
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h1' }];
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('feature'))!;
    return { container, rows, badge };
  }

  const checkedOut = () => globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'checkDirty');

  it('a plain click selects the commit at once, with no delay', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[1], { detail: 1 });
    expect(uiStore.selectedCommitHash).toBe('h2');
  });

  it('a double-click checks out and leaves the commit selected', async () => {
    const { rows } = await renderGraph();
    await doubleClick(rows[1]);
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(checkedOut()).toBe(true);
  });

  it('a double-click on the HEAD row or the checked-out branch badge does not check out', async () => {
    const { container, rows } = await renderGraph();
    await doubleClick(rows[0]);
    expect(uiStore.selectedCommitHash).toBe('h1');
    expect(checkedOut()).toBe(false);
    const headBadge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('main'))!;
    await doubleClick(headBadge);
    expect(checkedOut()).toBe(false);
  });

  it('a double-click on the already-selected commit keeps it selected', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[1], { detail: 1 });
    await doubleClick(rows[1]);
    expect(uiStore.selectedCommitHash).toBe('h2');
  });

  it('with commit-row double-click checkout off, a double-click only selects', async () => {
    uiStore.dblClickCheckoutCommitRow = false;
    const { rows, badge } = await renderGraph();
    await doubleClick(rows[1]);
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(checkedOut()).toBe(false);
    // Badges are their own setting.
    await doubleClick(badge);
    expect(checkedOut()).toBe(true);
  });

  it('with ref-badge double-click checkout off, a badge acts as part of the row', async () => {
    uiStore.dblClickCheckoutRefBadge = false;
    const { rows, badge } = await renderGraph();
    await doubleClick(badge);
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(checkedOut()).toBe(false);
    // Rows are their own setting.
    await doubleClick(rows[1]);
    expect(checkedOut()).toBe(true);
  });

  it('Enter on a badge that checks out stops there, so its row is not selected too', async () => {
    const { badge } = await renderGraph();
    uiStore.selectedCommitHash = null;
    await fireEvent.keyDown(badge, { key: 'Enter' });
    expect(checkedOut()).toBe(true);
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('Space on a badge checks out, as on any button', async () => {
    const { badge } = await renderGraph();
    await fireEvent.keyDown(badge, { key: ' ' });
    expect(checkedOut()).toBe(true);
  });

  it('a badge shows its focus ring for the keyboard, not for a click', async () => {
    const { badge } = await renderGraph();
    await fireEvent.keyDown(window, { key: 'Tab' });
    await fireEvent.focus(badge);
    expect(badge.hasAttribute('data-focus-ring')).toBe(true);
    await fireEvent.blur(badge);
    expect(badge.hasAttribute('data-focus-ring')).toBe(false);
    await fireEvent.pointerDown(badge);
    await fireEvent.focus(badge);
    expect(badge.hasAttribute('data-focus-ring')).toBe(false);
  });

  it('is a grid whose rows tell their position and selection', async () => {
    const { rows } = await renderGraph();
    const grid = rows[0].parentElement!;
    expect(grid.getAttribute('role')).toBe('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe(String(rows.length));
    expect(grid.getAttribute('aria-label')).toBeTruthy();
    await fireEvent.keyDown(rows[1], { key: ' ' });
    expect(Array.from(rows, r => r.getAttribute('aria-selected'))).toEqual(Array.from(rows, (_, i) => String(i === 1)));
    expect(rows[1].getAttribute('aria-rowindex')).toBe('2');
    expect(rows[1].querySelectorAll('[role="gridcell"]')).toHaveLength(4);
  });

  it('with ref-badge double-click checkout off, Enter on a badge checks nothing out either', async () => {
    uiStore.dblClickCheckoutRefBadge = false;
    const { badge } = await renderGraph();
    await fireEvent.keyDown(badge, { key: 'Enter' });
    expect(checkedOut()).toBe(false);
    expect(uiStore.selectedCommitHash).toBe('h2');
  });

  it('a double-click in selection mode never checks out', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[0], { ctrlKey: true });
    expect(uiStore.multiSelectArmed).toBe(true);
    await doubleClick(rows[1]);
    expect(checkedOut()).toBe(false);
  });
});

describe('CommitGraph keyboard focus', () => {
  it('has a single tab stop: the selected row, else the first row', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two'), makeCommit('h3', 'three')]));
    uiStore.selectedCommitHash = null;
    const { container } = renderCommitGraph();
    await tick();
    const stops = () => [...container.querySelectorAll<HTMLElement>('.commit-row[tabindex="0"]')].map(r => r.dataset.hash);
    expect(stops()).toEqual(['h1']);
    uiStore.selectedCommitHash = 'h2';
    await tick();
    expect(stops()).toEqual(['h2']);
    uiStore.selectedCommitHash = null;
  });

  it("puts only the tab-stop row's ref badges in the tab order", async () => {
    const withBranch = (hash: string): Commit => ({ ...makeCommit(hash, hash), refs: [{ type: 'branch', name: `b-${hash}` }] });
    commitStore.setData(makeGraphData([withBranch('h1'), withBranch('h2'), withBranch('h3')]));
    uiStore.selectedCommitHash = 'h2';
    const { container } = renderCommitGraph();
    await tick();
    const tabbableBadges = [...container.querySelectorAll<HTMLElement>('.ref-badge[tabindex="0"]')].map(b => b.textContent?.trim());
    expect(tabbableBadges).toEqual(['b-h2']);
  });

  it('arrow navigation moves DOM focus to the newly selected row', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two'), makeCommit('h3', 'three')]));
    uiStore.selectedCommitHash = 'h1';
    const { container } = renderCommitGraph();
    await tick();
    container.querySelector<HTMLElement>('.commit-row[data-hash="h1"]')!.focus();
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect((document.activeElement as HTMLElement).dataset.hash).toBe('h2');
    // Reached by keyboard: the row shows the focus ring.
    expect(container.querySelector('.commit-row.focus-ring')?.getAttribute('data-hash')).toBe('h2');
    uiStore.selectedCommitHash = null;
  });

  describe('Esc spent elsewhere', () => {
    async function armed() {
      commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
      uiStore.multiSelectArmed = true;
      uiStore.selectedCommitHashes = ['h1', 'h2'];
      uiStore.showBottomPanel = true;
      renderCommitGraph();
      await tick();
    }

    it('leaves the multi-selection alone while a modal takes the Esc', async () => {
      await armed();
      modalStore.openStashSave();
      await fireEvent.keyDown(window, { key: 'Escape' });
      expect(uiStore.showBottomPanel).toBe(true);
      modalStore.closeStashSave();
      uiStore.exitMultiSelect();
    });

    it('leaves the multi-selection alone when another control handled the Esc', async () => {
      await armed();
      const consume = (e: Event) => e.preventDefault();
      document.body.addEventListener('keydown', consume);
      await fireEvent.keyDown(document.body, { key: 'Escape' });
      document.body.removeEventListener('keydown', consume);
      expect(uiStore.showBottomPanel).toBe(true);
      await fireEvent.keyDown(window, { key: 'Escape' });
      expect(uiStore.showBottomPanel).toBe(false);
      uiStore.exitMultiSelect();
    });
  });

  it('a mouse-focused row shows no focus ring, even after a later key press', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
    uiStore.selectedCommitHash = null;
    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelector<HTMLElement>('.commit-row[data-hash="h1"]')!;
    await fireEvent.pointerDown(row);
    row.focus();
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
    await fireEvent.keyDown(window, { key: 'Escape' });
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
  });

  it('clearing the selection drops a keyboard focus ring, like a mouse-selected row', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two'), makeCommit('h3', 'three')]));
    uiStore.selectedCommitHash = 'h1';
    const { container } = renderCommitGraph();
    await tick();
    container.querySelector<HTMLElement>('.commit-row[data-hash="h1"]')!.focus();
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(container.querySelector('.commit-row.focus-ring')?.getAttribute('data-hash')).toBe('h2');
    // Esc in App clears the selection this way.
    uiStore.selectCommit(null);
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
  });

  it('the ring returns when ↓ after Esc re-selects the row that still has focus', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
    uiStore.selectedCommitHash = 'h2';
    const { container } = renderCommitGraph();
    await tick();
    container.querySelector<HTMLElement>('.commit-row[data-hash="h2"]')!.focus();
    await fireEvent.keyDown(window, { key: 'ArrowUp' });
    await tick(); await tick();
    expect((document.activeElement as HTMLElement).dataset.hash).toBe('h1');
    uiStore.selectCommit(null);
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
    // Nothing selected: ↓ starts at the top, h1, which already holds DOM focus.
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(uiStore.selectedCommitHash).toBe('h1');
    expect(container.querySelector('.commit-row.focus-ring')?.getAttribute('data-hash')).toBe('h1');
    uiStore.selectedCommitHash = null;
  });

  it('arrow navigation does not steal focus from outside the graph', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
    uiStore.selectedCommitHash = 'h1';
    renderCommitGraph();
    await tick();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(document.activeElement).toBe(outside);
    outside.remove();
    uiStore.selectedCommitHash = null;
  });
});

describe('CommitGraph Esc during a bisect', () => {

  it('spends the Esc that resets a found bisect, so the app does not also close the panel', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one')]));
    renderCommitGraph({ bisectActive: true, bisectCulpritHash: 'h1' });
    await tick();
    globalThis.__postedMessages = [];
    const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).toContain('bisectReset');
  });
});

describe('CommitGraph jump path', () => {
  afterEach(() => { cleanup(); uiStore.selectedCommitHash = null; });

  // X and the merge M both have P1 as first parent; M also merges P2.
  function data(uncommittedSubject: string) {
    return [
      makeCommit(UNCOMMITTED_HASH, uncommittedSubject),
      makeCommit('x0000000', 'x', ['p1000000']),
      makeCommit('m0000000', 'merge', ['p1000000', 'p2000000']),
      makeCommit('p2000000', 'p2', ['p1000000']),
      makeCommit('p1000000', 'p1'),
    ];
  }

  it('survives an uncommitted-row update: Ctrl+Up still retraces to where the jump came from', async () => {
    commitStore.setData(makeGraphData(data('1 file')));
    renderCommitGraph();
    await tick();
    uiStore.selectedCommitHash = 'm0000000';
    await tick();
    await fireEvent.keyDown(window, { key: 'ArrowDown', ctrlKey: true });
    expect(uiStore.selectedCommitHash).toBe('p1000000');
    // Saving a file replaces only the uncommitted row.
    commitStore.replaceUncommittedRow(makeCommit(UNCOMMITTED_HASH, '2 files'));
    await tick();
    await fireEvent.keyDown(window, { key: 'ArrowUp', ctrlKey: true });
    expect(uiStore.selectedCommitHash).toBe('m0000000');
  });
});
