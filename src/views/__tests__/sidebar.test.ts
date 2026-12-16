import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Sidebar owns the five tree views; the providers are stubbed so this tests
// only its own work: descriptions, refresh of visible views, stale hidden
// views, and the debounced/queued refresh.
const H = vi.hoisted(() => ({
  views: [] as Array<{
    id: string;
    description: string;
    message: string | undefined;
    visible: boolean;
    fireVisibility(visible: boolean): void;
    reveal: ReturnType<typeof vi.fn>;
  }>,
  providers: [] as Array<{ refresh: ReturnType<typeof vi.fn>; setGitService: ReturnType<typeof vi.fn>; show: ReturnType<typeof vi.fn>; getCurrentItem: () => unknown }>,
  logWarning: vi.fn(),
}));

vi.mock('vscode', () => ({
  window: {
    createTreeView: (id: string) => {
      let listener: (e: { visible: boolean }) => void = () => {};
      const view = {
        id,
        description: '',
        message: undefined,
        visible: true,
        reveal: vi.fn(async () => {}),
        onDidChangeVisibility: (cb: typeof listener) => { listener = cb; return { dispose() {} }; },
        fireVisibility(visible: boolean) { view.visible = visible; listener({ visible }); },
        dispose() {},
      };
      H.views.push(view);
      return view;
    },
  },
}));

function stubProvider() {
  return class {
    refresh = vi.fn(async () => {});
    setGitService = vi.fn();
    show = vi.fn();
    prefetch = vi.fn(async () => {});
    getCurrentItem: () => unknown = () => null;
    dispose() {}
    constructor() { H.providers.push(this); }
  };
}
vi.mock('../../utils/log', () => ({ logWarning: H.logWarning }));
vi.mock('../branches-view', () => ({ BranchesViewProvider: stubProvider() }));
vi.mock('../remotes-view', () => ({ RemotesViewProvider: stubProvider() }));
vi.mock('../tags-view', () => ({ TagsViewProvider: stubProvider() }));
vi.mock('../stashes-view', () => ({ StashesViewProvider: stubProvider() }));
vi.mock('../worktrees-view', () => ({ WorktreesViewProvider: stubProvider() }));

import { Sidebar } from '../sidebar';
import type { GitService } from '../../git/git-service';

/** A GitService stand-in; the sidebar itself only asks it to drop shared reads. */
const fakeService = () => ({ invalidateReads: vi.fn() }) as unknown as GitService;
const svc = fakeService();

beforeEach(() => {
  H.views = [];
  H.providers = [];
});

describe('Sidebar', () => {
  it('creates the five views, described by the repo folder name', () => {
    const sidebar = new Sidebar(svc, '/work/my-repo');
    expect(H.views.map(v => v.id)).toEqual([
      'gitGraphPlus.branches', 'gitGraphPlus.remotes', 'gitGraphPlus.tags', 'gitGraphPlus.stashes', 'gitGraphPlus.worktrees',
    ]);
    expect(H.views.every(v => v.description === 'my-repo')).toBe(true);

    const other = fakeService();
    sidebar.setRepo(other, '/work/other');
    expect(H.views.every(v => v.description === 'other')).toBe(true);
    expect(H.providers.every(p => p.setGitService.mock.calls[0][0] === other)).toBe(true);
  });

  // Each provider used to refresh itself on setGitService, and the caller then
  // scheduled another refresh on top, hidden views included.
  it('setRepo refreshes the visible views once, after the debounce', async () => {
    vi.useFakeTimers();
    try {
      const sidebar = new Sidebar(svc, '/repo');
      H.views[2].visible = false;
      sidebar.setRepo(fakeService(), '/other');
      expect(H.providers.every(p => p.refresh.mock.calls.length === 0)).toBe(true);
      await vi.runAllTimersAsync();
      expect(H.providers.map(p => p.refresh.mock.calls.length)).toEqual([1, 1, 0, 1, 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refreshes visible views now and a hidden one when it is shown', async () => {
    const sidebar = new Sidebar(svc, '/repo');
    H.views[2].visible = false;
    await sidebar.refresh();
    expect(H.providers.map(p => p.refresh.mock.calls.length)).toEqual([1, 1, 0, 1, 1]);

    H.views[2].fireVisibility(true);
    expect(H.providers[2].refresh).toHaveBeenCalledTimes(1);
    // Shown again without a change in between: nothing to refresh.
    H.views[2].fireVisibility(true);
    expect(H.providers[2].refresh).toHaveBeenCalledTimes(1);
  });

  it("a refresh drops the current repo's shared reads first", async () => {
    const first = fakeService();
    const sidebar = new Sidebar(first, '/repo');
    await sidebar.refresh();
    expect(first.invalidateReads).toHaveBeenCalledTimes(1);
    const second = fakeService();
    sidebar.setRepo(second, '/other');
    await sidebar.refresh();
    expect(second.invalidateReads).toHaveBeenCalledTimes(1);
  });

  it('runs a refresh requested mid-refresh once more afterwards', async () => {
    const sidebar = new Sidebar(svc, '/repo');
    let release!: () => void;
    H.providers[0].refresh.mockImplementationOnce(() => new Promise<void>(r => { release = r; }));
    const first = sidebar.refresh();
    void sidebar.refresh();
    void sidebar.refresh();
    release();
    await first;
    await vi.waitFor(() => expect(H.providers[1].refresh).toHaveBeenCalledTimes(2));
  });

  describe('showPanelData', () => {
    const data = { head: { detached: false, hash: 'h' }, branches: [], tags: [], remotes: [], stashes: [], worktrees: [] };

    it("shows the graph panel's refs in every view without asking git", async () => {
      const sidebar = new Sidebar(svc, '/repo');
      H.views[2].visible = false;
      sidebar.showPanelData(data, '/repo');
      expect(H.providers.every(p => p.show.mock.calls[0][0] === data)).toBe(true);
      expect(H.providers.every(p => p.refresh.mock.calls.length === 0)).toBe(true);
      // The hidden view got the data too, so showing it reads nothing.
      H.views[2].fireVisibility(true);
      expect(H.providers[2].refresh).not.toHaveBeenCalled();
    });

    it('drops the refresh its own watcher queued for the same change', async () => {
      vi.useFakeTimers();
      try {
        const sidebar = new Sidebar(svc, '/repo');
        sidebar.scheduleRefresh();
        sidebar.showPanelData(data, '/repo');
        await vi.advanceTimersByTimeAsync(1000);
        expect(H.providers.every(p => p.refresh.mock.calls.length === 0)).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('reveals the current branch after a short delay, but not once disposed', async () => {
      vi.useFakeTimers();
      try {
        const item = {};
        const sidebar = new Sidebar(svc, '/repo');
        H.providers[0].getCurrentItem = () => item;
        sidebar.showPanelData(data, '/repo');
        await vi.advanceTimersByTimeAsync(100);
        expect(H.views[0].reveal).toHaveBeenCalledWith(item, { select: false, focus: false, expand: true });

        sidebar.showPanelData(data, '/repo');
        sidebar.dispose();
        await vi.advanceTimersByTimeAsync(1000);
        expect(H.views[0].reveal).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("refreshes as usual for another repo's data", async () => {
      vi.useFakeTimers();
      try {
        const sidebar = new Sidebar(svc, '/repo');
        sidebar.showPanelData(data, '/other');
        expect(H.providers[0].show).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(300);
        expect(H.providers[0].refresh).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('scheduleRefresh', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('coalesces requests within the debounce window', async () => {
      const sidebar = new Sidebar(svc, '/repo');
      sidebar.scheduleRefresh();
      sidebar.scheduleRefresh();
      await vi.advanceTimersByTimeAsync(299);
      expect(H.providers[0].refresh).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(H.providers[0].refresh).toHaveBeenCalledTimes(1);
    });

    it('logs a failed scheduled refresh instead of leaving it unhandled', async () => {
      const sidebar = new Sidebar(svc, '/repo');
      H.providers[0].refresh.mockRejectedValueOnce(new Error('git failed'));
      sidebar.scheduleRefresh();
      await vi.advanceTimersByTimeAsync(300);
      expect(H.logWarning).toHaveBeenCalledWith('sidebar refresh failed', expect.any(Error));
    });

    it('drops a pending refresh on dispose', async () => {
      const sidebar = new Sidebar(svc, '/repo');
      sidebar.scheduleRefresh();
      sidebar.dispose();
      await vi.advanceTimersByTimeAsync(1000);
      expect(H.providers[0].refresh).not.toHaveBeenCalled();
    });
  });
});
