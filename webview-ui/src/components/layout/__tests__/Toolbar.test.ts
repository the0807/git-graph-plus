import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import Toolbar from '../Toolbar.svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { applyStoreMessage } from '../../../lib/store-messages';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { modalStore } from '../../../lib/stores/modals.svelte';
import { waitUntil } from '../../../__tests__/wait-until';
import { postFromHost, replyToLatest, settle } from '../../../__tests__/host-reply';
import { CLASSIC_FLOW, GITHUB_FLOW } from '../../../__tests__/flow-config';

// Toolbar buttons are located by their codicon (or wrapper) instead of by
// position, so reordering the toolbar doesn't break these tests.
const toolbarBtns = (c: HTMLElement) =>
  Array.from(c.querySelectorAll<HTMLButtonElement>('.toolbar-btn'));
const iconBtn = (c: HTMLElement, icon: string) =>
  toolbarBtns(c).find(b => b.querySelector(`.codicon-${icon}`))!;
const getFetch = (c: HTMLElement) => iconBtn(c, 'cloud-download');
const getPull = (c: HTMLElement) => iconBtn(c, 'arrow-down');
const getPush = (c: HTMLElement) => iconBtn(c, 'arrow-up');
const getStash = (c: HTMLElement) => iconBtn(c, 'archive');
const getFlow = (c: HTMLElement) => iconBtn(c, 'git-branch');

beforeEach(() => {
  modalStore.closeAll();
  globalThis.__postedMessages = [];
  // The modals the toolbar opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

describe('Toolbar — repository', () => {
  it('names no repository before the list is here', async () => {
    uiStore.repos = [];
    uiStore.activeRepo = '';
    const { container } = render(Toolbar);
    expect(container.querySelector('.repo-pill')).toBeNull();
    uiStore.activeRepo = '/work/app';
    await tick();
    expect(container.querySelector('.repo-name')!.textContent!.trim()).toBe('app');
  });
});

describe('Toolbar — view tabs', () => {
  it('renders the four view-mode tabs and graph is active by default', () => {
    const { container } = render(Toolbar);
    const tabs = container.querySelectorAll<HTMLButtonElement>('.view-tab');
    expect(tabs.length).toBe(4);
    expect(tabs[0].classList.contains('active')).toBe(true);
    // The selected view is announced, not only colored.
    expect([...tabs].map(t => t.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
  });

  it('clicking a tab switches the uiStore.viewMode', async () => {
    const { container } = render(Toolbar);
    const tabs = container.querySelectorAll<HTMLButtonElement>('.view-tab');
    await fireEvent.click(tabs[2]); // log
    expect(uiStore.viewMode).toBe('log');
    await fireEvent.click(tabs[3]); // stats
    expect(uiStore.viewMode).toBe('stats');
    await fireEvent.click(tabs[0]); // back to graph
    expect(uiStore.viewMode).toBe('graph');
  });
});

describe('Toolbar — fetch / pull / push', () => {
  it('fetch and push with no remotes open the no-remotes error, which cancel closes', async () => {
    const { container } = render(Toolbar);
    for (const button of [getFetch, getPush]) {
      await fireEvent.click(button(container));
      await waitFor(() => expect(document.body.textContent ?? '').toMatch(/no remotes|add remote/i));
      // The first button of the form is Cancel.
      await fireEvent.click(document.querySelector<HTMLButtonElement>('.form-actions button')!);
      await waitFor(() => expect(document.querySelector('button.primary')).toBeNull());
    }
  });

  it('fetch button with multiple remotes opens the fetch modal via modalStore', async () => {
    branchStore.remotes = [
      { name: 'origin', fetchUrl: '', pushUrl: '' },
      { name: 'upstream', fetchUrl: '', pushUrl: '' },
    ];
    const openFetch = vi.spyOn(modalStore, 'openFetch');
    const { container } = render(Toolbar);
    await fireEvent.click(getFetch(container));
    expect(openFetch).toHaveBeenCalledWith('origin');
  });

  it('fetch button with a single remote fetches without opening the modal, once no tag differs', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    const openFetch = vi.spyOn(modalStore, 'openFetch');
    const { container } = render(Toolbar);
    globalThis.__postedMessages = [];
    await fireEvent.click(getFetch(container));
    expect(openFetch).not.toHaveBeenCalled();
    expect(uiStore.operating).toBe('fetch');
    replyToLatest('getTagClashes', 'tagClashes', { clashes: [] });
    await settle();
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'fetch'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { remote: string; prune: boolean } }).payload).toMatchObject({
      remote: 'origin', prune: true,
    });
    expect(uiStore.operating).toBe('fetch');
  });

  it('pull button on a branch with an upstream calls modalStore.openPull', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    branchStore.branches = [{ name: 'main', current: true, upstream: 'origin/main', ahead: 0, behind: 0, hash: 'a1' }];
    const openPull = vi.spyOn(modalStore, 'openPull');
    const { container } = render(Toolbar);
    await fireEvent.click(getPull(container));
    expect(openPull).toHaveBeenCalled();
  });

  it('push button with remotes calls modalStore.openPush', async () => {
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
    branchStore.branches = [{ name: 'main', current: true, upstream: 'origin/main', ahead: 0, behind: 0, hash: 'a1' }];
    const openPush = vi.spyOn(modalStore, 'openPush');
    const { container } = render(Toolbar);
    await fireEvent.click(getPush(container));
    expect(openPush).toHaveBeenCalledWith('origin');
  });
});

describe('Toolbar — refresh', () => {
  it('its menu item calls onRefresh and closes the menu', async () => {
    const onRefresh = vi.fn();
    const { container } = render(Toolbar, { onRefresh });
    await fireEvent.click(iconBtn(container, 'menu'));
    await fireEvent.click(container.querySelector('.more-dropdown .codicon-refresh')!.closest('button')!);
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(container.querySelector('.more-dropdown')).toBeNull();
  });

  it('shows its spinner on the menu button, which still opens the menu', async () => {
    uiStore.operating = 'refresh';
    const { container } = render(Toolbar);
    const button = container.querySelector<HTMLButtonElement>('.more-wrapper .toolbar-btn')!;
    expect(button.querySelector('.spinner')).not.toBeNull();
    await fireEvent.click(button);
    expect(container.querySelector<HTMLButtonElement>('.more-dropdown .flow-dropdown-item')!.disabled).toBe(true);
  });

  it('disables toolbar buttons while operating', async () => {
    uiStore.operating = 'refresh';
    const { container } = render(Toolbar);
    // The menu button is always enabled; every operation button is disabled.
    toolbarBtns(container).forEach(b => {
      if (b.closest('.more-wrapper')) return;
      expect(b.disabled).toBe(true);
    });
  });

  it('its own answer clears the operating state of a fetch or refresh', async () => {
    const logData = { commits: [], hasMore: false, currentLimit: 100 };
    render(Toolbar);
    const ends = async (operating: typeof uiStore.operating, post: () => void) => {
      uiStore.operating = operating;
      post();
      await waitFor(() => expect(uiStore.operating).toBeNull());
    };
    await ends('fetch', () => postFromHost('operationComplete', { operation: 'fetch' }));
    await ends('refresh', () => postFromHost('logData', logData));
    // A refresh superseded by a watcher refresh ends with its fullRefresh.
    await ends('refresh', () => postFromHost('fullRefresh', { logData, branchData: { branches: [], tags: [], remotes: [], stashes: [], worktrees: [], head: { detached: false, hash: '' } } }));
  });
});

describe('Toolbar — menu', () => {
  const menuItem = (c: HTMLElement, label: string) =>
    Array.from(c.querySelectorAll<HTMLButtonElement>('.more-dropdown .flow-dropdown-item'))
      .find(b => b.textContent?.trim() === label)!;

  beforeEach(() => {
    modalStore.closeManageRemotes();
    modalStore.closeUserDetails();
  });

  it('its button stays enabled while operating; an outside click or Escape closes its menu', async () => {
    uiStore.operating = 'fetch';
    const { container } = render(Toolbar);
    const button = iconBtn(container, 'menu');
    expect(button.disabled).toBe(false);
    for (const close of [() => fireEvent.mouseDown(document.body), () => fireEvent.keyDown(window, { key: 'Escape' })]) {
      expect(container.querySelector('.more-dropdown')).toBeNull();
      await fireEvent.click(button);
      expect(container.querySelector('.more-dropdown')).not.toBeNull();
      await close();
    }
    expect(container.querySelector('.more-dropdown')).toBeNull();
  });

  it('lists its items in order', async () => {
    const { container } = render(Toolbar);
    await fireEvent.click(iconBtn(container, 'menu'));
    const labels = Array.from(container.querySelectorAll('.more-dropdown .flow-dropdown-item'))
      .map(b => b.textContent?.trim());
    expect(labels).toEqual(['Refresh', 'Undo Last Action', 'Clean Up Branches', 'Manage Remotes', 'User Details', 'Extension Settings']);
  });

  it('its items open the extension settings and the modals, closing the menu', async () => {
    const { container } = render(Toolbar);
    globalThis.__postedMessages = [];
    for (const label of ['Extension Settings', 'Manage Remotes', 'User Details']) {
      await fireEvent.click(iconBtn(container, 'menu'));
      await fireEvent.click(menuItem(container, label));
      expect(container.querySelector('.more-dropdown')).toBeNull();
    }
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).toContain('openExtensionSettings');
    expect(modalStore.manageRemotes.show).toBe(true);
    expect(modalStore.userDetails.show).toBe(true);
  });

  it('moves through the menu with the arrow keys, from the button too, past disabled items', async () => {
    uiStore.operating = null;
    const { container } = render(Toolbar);
    const button = iconBtn(container, 'menu');
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    const focused = () => document.activeElement?.textContent?.trim();
    button.focus();
    await press('ArrowDown');
    expect(outside).toHaveBeenCalledTimes(1);
    await fireEvent.click(button);
    await press('ArrowDown');
    expect(focused()).toBe('Refresh');
    await press('ArrowUp');
    expect(focused()).toBe('Extension Settings');
    uiStore.operating = 'fetch';
    await tick();
    menuItem(container, 'Extension Settings').focus();
    await press('ArrowDown');
    expect(focused()).toBe('Extension Settings');
    // The graph's own arrow keys don't get them.
    expect(outside).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outside);
  });

  it('git-running items are disabled while operating; Settings is not', async () => {
    uiStore.operating = 'fetch';
    const { container } = render(Toolbar);
    await fireEvent.click(iconBtn(container, 'menu'));
    expect(menuItem(container, 'Manage Remotes').disabled).toBe(true);
    expect(menuItem(container, 'User Details').disabled).toBe(true);
    expect(menuItem(container, 'Extension Settings').disabled).toBe(false);
  });
});

describe('Toolbar — branch badges', () => {
  it.each([[true, 'fades a number out as a pull takes it away'], [false, 'takes it away at once with motion off']])('animations %s: %s', async (on) => {
    uiStore.animations = on;
    const show = async (behind: number) => {
      branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind, hash: 'h', upstream: 'origin/main' }];
      await tick();
      await Promise.resolve();
    };
    await show(3);
    render(Toolbar);
    const animate = vi.spyOn(Element.prototype, 'animate');
    try {
      await show(0);
      expect(animate.mock.contexts.some(el => (el as Element).matches('.pull-badge'))).toBe(on);
    } finally {
      animate.mockRestore();
    }
  });

  it('badges show how far the current branch is behind and ahead', () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 5, behind: 3, hash: 'h', upstream: 'origin/main' },
    ];
    const { container } = render(Toolbar);
    expect(container.querySelector('.pull-badge')?.textContent).toBe('3');
    expect(container.querySelector('.push-badge')?.textContent).toBe('5');
  });

  it('icon-only action buttons have accessible names; pull/push include the counts', () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 2, behind: 3, hash: 'h', upstream: 'origin/main' },
    ];
    const { container } = render(Toolbar);
    const labels = [...container.querySelectorAll<HTMLButtonElement>('.toolbar-right > .toolbar-btn')]
      .map(b => b.getAttribute('aria-label'));
    expect(labels).toContain('Fetch');
    expect(labels).toContain('Pull, 3 commits to pull');
    expect(labels).toContain('Push, 2 commits to push');
  });

  it('marks a branch without an upstream, or whose upstream is gone, as unpublished', () => {
    const branch = { name: 'feat', current: true, ahead: 0, behind: 0, hash: 'h' };
    for (const [over, shown] of [[{}, true], [{ upstream: 'origin/feat', upstreamGone: true }, true], [{ upstream: 'origin/feat' }, false]] as const) {
      branchStore.branches = [{ ...branch, ...over }];
      const { container, unmount } = render(Toolbar);
      expect(container.querySelector('.unpublished-icon') !== null, JSON.stringify(over)).toBe(shown);
      unmount();
    }
  });

  it('shows the branch with the repository, which would push it aside', async () => {
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }];
    const { container } = render(Toolbar);
    expect(container.querySelector('.branch-name')).toBeNull();
    uiStore.repos = [{ path: '/r/app', name: 'app', type: 'root' }];
    uiStore.activeRepo = '/r/app';
    await tick();
    expect(container.querySelector('.repo-name')?.textContent?.trim()).toBe('app');
    expect(container.querySelector('.branch-name')?.textContent).toBe('main');
  });

  it('marks the branch button as one that opens a menu', () => {
    const { container } = render(Toolbar);
    const marked = [...container.querySelectorAll('.toolbar-btn:has(> .codicon-chevron-down)')];
    expect(marked.map(b => [b.getAttribute('aria-label'), b.getAttribute('aria-haspopup')])).toEqual([['Branch Actions', 'true']]);
  });

  it('hides the branch of the repository it switched away from', async () => {
    const branch = (name: string) => ({ name, current: true, ahead: 0, behind: 0, hash: 'h' });
    branchStore.branches = [branch('main')];
    uiStore.activeRepo = '/r/app';
    const { container } = render(Toolbar);
    expect(container.querySelector('.branch-name')?.textContent).toBe('main');
    applyStoreMessage({ type: 'repoChanged', payload: { what: 'repo' } });
    await tick();
    expect(container.querySelector('.branch-name')).toBeNull();
    branchStore.setData({ head: { detached: false, hash: 'h' }, branches: [branch('dev')], tags: [], remotes: [], stashes: [], worktrees: [] });
    await tick();
    expect(container.querySelector('.branch-name')?.textContent).toBe('dev');
  });

  it('shows only the short SHA with a commit icon when HEAD is detached', () => {
    uiStore.activeRepo = '/r/app';
    branchStore.branches = [{ name: 'main', current: false, ahead: 0, behind: 0, hash: 'h' }];
    branchStore.head = { detached: true, hash: 'abc1234def567' };
    const { container } = render(Toolbar);
    const text = container.querySelector('.branch-name')?.textContent?.trim() ?? '';
    expect(text).toBe('abc1234');
    expect(container.querySelector('.branch-icon')?.classList).toContain('codicon-git-commit');
    expect(container.querySelector('.unpublished-icon')).toBeNull();
  });

  it('goes to HEAD from the branch, which stands out while HEAD is out of view', async () => {
    uiStore.activeRepo = '/r/app';
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }];
    branchStore.head = { detached: false, hash: 'h' };
    const onGoToHead = vi.fn();
    const { container, rerender } = render(Toolbar, { onGoToHead });
    const button = container.querySelector<HTMLButtonElement>('.current-branch')!;
    expect(button.getAttribute('aria-label')).toBe('main - Jump to HEAD');
    await fireEvent.click(button);
    expect(onGoToHead).toHaveBeenCalledTimes(1);
    expect(button.classList).not.toContain('away');
    await rerender({ onGoToHead, headAway: true });
    expect(button.classList).toContain('away');
  });

  it('has nowhere to go in a repository without commits', () => {
    uiStore.activeRepo = '/r/app';
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: '' }];
    branchStore.head = { detached: false, hash: '' };
    const { container } = render(Toolbar);
    expect(container.querySelector<HTMLButtonElement>('.current-branch')!.disabled).toBe(true);
  });
});

describe('Toolbar — repo dropdown', () => {
  it('shows the active repo name, or the first repo before one is known', () => {
    uiStore.repos = [{ path: '/repo/first', name: 'first-repo', type: 'root' }, { path: '/repo/main', name: 'main-repo', type: 'root' }];
    for (const [active, name] of [['/repo/main', 'main-repo'], ['', 'first-repo']]) {
      uiStore.activeRepo = active;
      const { container, unmount } = render(Toolbar);
      expect(container.querySelector('.repo-name')?.textContent?.trim()).toBe(name);
      unmount();
    }
  });

  it('shows the active repo even when it is missing from the repo list (issue #96)', () => {
    // VS Code's SCM can switch to a repo the extension's discovery missed, so
    // the active path has no entry in the list. The header must follow the
    // active repo instead of falling back to the first (previously active) one.
    uiStore.repos = [{ path: 'C:\\repo\\alpha', name: 'alpha', type: 'root' }];
    uiStore.activeRepo = 'C:\\repo\\beta';
    const { container } = render(Toolbar);
    expect(container.querySelector('.repo-name')?.textContent?.trim()).toBe('beta');
  });

  it('with several repos a dropdown opens, closes on an outside click, and switches to the chosen one', async () => {
    uiStore.repos = [{ path: '/r/a', name: 'a', type: 'root' }];
    uiStore.activeRepo = '/r/a';
    const single = render(Toolbar);
    expect(single.container.querySelector('.repo-chevron')).toBeNull();
    single.unmount();

    uiStore.repos = [
      { path: '/r/a', name: 'a', type: 'root' },
      { path: '/r/b', name: 'b', type: 'submodule' },
    ];
    const { container } = render(Toolbar);
    expect(container.querySelector('.repo-chevron')).not.toBeNull();
    const pill = container.querySelector<HTMLButtonElement>('.repo-pill')!;
    await fireEvent.click(pill);
    expect(container.querySelector('.repo-dropdown')).not.toBeNull();
    await fireEvent.mouseDown(document.body);
    expect(container.querySelector('.repo-dropdown')).toBeNull();

    await fireEvent.click(pill);
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.repo-dropdown-item')[1]);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'switchRepo', payload: { path: '/r/b' } });
  });
});

describe('Toolbar — repo dropdown filter (issue #121)', () => {
  const manyRepos = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      path: `/r/repo-${String(i).padStart(2, '0')}`,
      name: `repo-${String(i).padStart(2, '0')}`,
      type: 'root' as const,
    }));
  const openDropdown = async (c: HTMLElement) =>
    fireEvent.click(c.querySelector<HTMLButtonElement>('.repo-pill')!);
  const itemNames = (c: HTMLElement) =>
    Array.from(c.querySelectorAll('.repo-dropdown-item-name')).map(e => e.textContent?.trim());
  const lastSwitchPath = () => {
    const req = globalThis.__postedMessages.filter(
      (m) => (m.data as { type?: string }).type === 'switchRepo'
    ).at(-1);
    return (req?.data as { payload: { path: string } } | undefined)?.payload.path;
  };

  it('shows a focused filter input for a long repo list only', async () => {
    uiStore.repos = manyRepos(3);
    uiStore.activeRepo = '/r/repo-00';
    const short = render(Toolbar);
    await openDropdown(short.container);
    expect(short.container.querySelector('.repo-filter-wrap .menu-search-input')).toBeNull();
    short.unmount();

    uiStore.repos = manyRepos(20);
    const { container } = render(Toolbar);
    await openDropdown(container);
    const input = container.querySelector<HTMLInputElement>('.repo-filter-wrap .menu-search-input');
    expect(input).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it('filters repos by name, case-insensitively, saying when nothing matches', async () => {
    uiStore.repos = manyRepos(20);
    uiStore.activeRepo = '/r/repo-00';
    const { container } = render(Toolbar);
    await openDropdown(container);
    const input = container.querySelector<HTMLInputElement>('.repo-filter-wrap .menu-search-input')!;
    await fireEvent.input(input, { target: { value: 'REPO-1' } });
    expect(itemNames(container)).toEqual(
      Array.from({ length: 10 }, (_, i) => `repo-1${i}`)
    );
    expect(container.querySelector('.repo-dropdown-empty')).toBeNull();
    await fireEvent.input(input, { target: { value: 'zzz' } });
    expect(itemNames(container)).toEqual([]);
    expect(container.querySelector('.repo-dropdown-empty')).not.toBeNull();
  });

  it('Enter switches to the first match; arrow keys move the highlight', async () => {
    uiStore.repos = manyRepos(20);
    uiStore.activeRepo = '/r/repo-00';
    const { container } = render(Toolbar);
    await openDropdown(container);
    const input = container.querySelector<HTMLInputElement>('.repo-filter-wrap .menu-search-input')!;
    await fireEvent.input(input, { target: { value: 'repo-1' } });
    globalThis.__postedMessages = [];
    await fireEvent.keyDown(input, { key: 'ArrowDown' });
    await fireEvent.keyDown(input, { key: 'ArrowDown' });
    await fireEvent.keyDown(input, { key: 'ArrowUp' });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(lastSwitchPath()).toBe('/r/repo-11');
    expect(container.querySelector('.repo-dropdown')).toBeNull();
  });

  it('clears the filter when the dropdown is reopened', async () => {
    uiStore.repos = manyRepos(20);
    uiStore.activeRepo = '/r/repo-00';
    const { container } = render(Toolbar);
    await openDropdown(container);
    await fireEvent.input(container.querySelector<HTMLInputElement>('.repo-filter-wrap .menu-search-input')!, { target: { value: 'repo-1' } });
    await fireEvent.mouseDown(document.body);
    await openDropdown(container);
    expect(container.querySelector<HTMLInputElement>('.repo-filter-wrap .menu-search-input')!.value).toBe('');
    expect(itemNames(container)).toHaveLength(20);
  });
});

describe('Toolbar — flow dropdown', () => {
  it('opening the flow dropdown asks for its state; an outside click closes it', async () => {
    const { container } = render(Toolbar);
    globalThis.__postedMessages = [];
    await fireEvent.click(getFlow(container));
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toContain('checkFlowStatus');
    expect(types).toContain('getFlowBranches');
    expect(container.querySelector('.flow-dropdown')).not.toBeNull();
    await fireEvent.mouseDown(document.body);
    expect(container.querySelector('.flow-dropdown')).toBeNull();
  });

  it('knows the Flow state before the menu opens, keeps it on a reopen, and drops it with the repository', async () => {
    const { container } = render(Toolbar);
    const asked = () => globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === 'checkFlowStatus').length;
    const last = () => [...container.querySelectorAll('.flow-dropdown-item')].at(-1)?.textContent?.trim();
    uiStore.activeRepo = '/r/a';
    await tick();
    expect(asked(), 'the first repository').toBe(1);
    postFromHost('flowStatus', { cli: 'next', initialized: true, config: GITHUB_FLOW });
    await tick();
    for (const open of ['first open', 'reopen']) {
      await fireEvent.click(getFlow(container));
      expect(last(), open).toBe('Start Feature');
      await fireEvent.click(getFlow(container));
    }
    expect(asked(), 'each open').toBe(3);
    postFromHost('operationComplete', { operation: 'flowInit' });
    await waitFor(() => expect(asked(), 'a flow operation').toBe(4));

    uiStore.activeRepo = '/r/b';
    await tick();
    expect(asked(), 'another repository').toBe(5);
    await fireEvent.click(getFlow(container));
    expect(container.querySelector('.flow-dropdown')?.textContent).toContain('Loading');
  });
});

describe('Toolbar — flow buttons', () => {
  it('creates a branch, tag or worktree from what is checked out', async () => {
    branchStore.branches = [{ name: 'work', current: true, ahead: 0, behind: 0, hash: 'a1' }];
    const openCreateBranch = vi.spyOn(modalStore, 'openCreateBranch');
    const openCreateTag = vi.spyOn(modalStore, 'openCreateTag');
    const { container } = render(Toolbar);
    const items = () => [...container.querySelectorAll<HTMLButtonElement>('.flow-dropdown > .flow-dropdown-item')];
    const pick = async (label: string) => {
      await fireEvent.click(getFlow(container));
      await fireEvent.click(items().find(i => i.textContent?.trim() === label)!);
      expect(container.querySelector('.flow-dropdown'), label).toBeNull();
    };

    await fireEvent.click(getFlow(container));
    expect(openCreateBranch, 'the button only opens the menu').not.toHaveBeenCalled();
    expect(items().slice(0, 3).map(i => i.textContent?.trim())).toEqual(['New Branch', 'New Tag', 'New Worktree']);
    await fireEvent.click(getFlow(container));

    await pick('New Branch');
    expect(openCreateBranch).toHaveBeenLastCalledWith('work');
    const hash = 'a'.repeat(40);
    for (const [head, ref] of [[hash, hash], ['', 'HEAD']]) {
      branchStore.head = { detached: false, hash: head };
      await pick('New Tag');
      expect(openCreateTag).toHaveBeenLastCalledWith(ref);
    }
    await pick('New Worktree');
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'worktreeAddModalRequest', payload: { startPoint: 'work' } });
  });

  it('offers Sync and Finish against the default branch only where no flow is set up', async () => {
    branchStore.branches = [{ name: 'work', current: true, ahead: 0, behind: 0, hash: 'a1' }];
    const { container } = render(Toolbar);
    const lean = () => [...container.querySelectorAll('.flow-dropdown > .flow-dropdown-item')]
      .map(i => i.textContent?.trim() ?? '').filter(text => /^(Sync|Finish) /.test(text));
    for (const [cli, initialized] of [['next', false], ['missing', false], ['next', true], ['missing', true]] as const) {
      uiStore.activeRepo = `/r/${cli}-${initialized}`;
      await fireEvent.click(getFlow(container));
      postFromHost('defaultBranch', { name: 'main' });
      await tick();
      expect(lean(), 'before the status is known').toEqual([]);
      postFromHost('flowStatus', { cli, initialized, config: initialized ? CLASSIC_FLOW : null });
      await waitFor(() => expect(container.querySelector('.flow-dropdown')?.textContent).not.toContain('Loading'));
      expect(lean(), `${cli}, set up: ${initialized}`).toEqual(initialized ? [] : [
        "Sync 'work' (Rebase on 'main')", "Finish 'work' (Merge into 'main')",
      ]);
      await fireEvent.click(getFlow(container));
    }
  });

  it('offers the one thing to do before a flow is set up, without a submenu', async () => {
    const openFlowInit = vi.spyOn(modalStore, 'openFlowInit');
    const { container } = render(Toolbar);
    const last = () => [...container.querySelectorAll<HTMLElement>('.flow-dropdown-item')].at(-1)!;
    for (const [cli, text] of [
      ['missing', 'Install git-flow-next for Workflows'],
      ['other', 'Install git-flow-next for Workflows'],
      ['next', 'Initialize Workflow'],
    ] as const) {
      await fireEvent.click(getFlow(container));
      postFromHost('flowStatus', { cli, initialized: false, config: null });
      await waitFor(() => expect(last().textContent?.trim(), cli).toBe(text));
      expect(container.querySelector('.flow-submenu'), cli).toBeNull();
      globalThis.__postedMessages = [];
      await fireEvent.click(last());
      if (cli === 'next') expect(openFlowInit).toHaveBeenCalled();
      else expect(globalThis.__postedMessages.map(m => m.data), cli).toContainEqual({ type: 'installGitFlow' });
    }
  });

  it('a type opens the FlowStart modal for it', async () => {
    const openFlowStart = vi.spyOn(modalStore, 'openFlowStart');
    const { container } = render(Toolbar);
    for (const [config, label, type] of [[CLASSIC_FLOW, 'Hotfix', 'hotfix'], [GITHUB_FLOW, 'Start Feature', 'feature']] as const) {
      await fireEvent.click(getFlow(container));
      postFromHost('flowStatus', { cli: 'next', initialized: true, config });
      const item = () => [...container.querySelectorAll<HTMLButtonElement>('.flow-dropdown-item')].find(i => i.textContent?.trim() === label);
      await waitFor(async () => {
        const flyout = container.querySelector('.flow-submenu-wrapper');
        if (flyout) await fireEvent.mouseEnter(flyout);
        expect(item()).toBeDefined();
      });
      await fireEvent.click(item()!);
      expect(openFlowStart).toHaveBeenLastCalledWith(type);
    }
  });

  it('opens a flyout with → and leaves it with ←', async () => {
    const { container } = render(Toolbar);
    await fireEvent.click(getFlow(container));
    postFromHost('flowStatus', { cli: 'next', initialized: true, config: CLASSIC_FLOW });
    postFromHost('flowBranches', { feature: ['one', 'two'] });
    const trigger = await waitFor(() => {
      const found = container.querySelector<HTMLElement>('.flow-submenu-trigger');
      expect(found).not.toBeNull();
      return found!;
    });
    trigger.focus();
    await tick();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    await fireEvent.keyDown(trigger, { key: 'ArrowRight' });
    const inside = [...trigger.parentElement!.querySelectorAll<HTMLElement>('.flow-submenu button')];
    expect(document.activeElement).toBe(inside[0]);
    await fireEvent.keyDown(inside[0], { key: 'End' });
    expect(document.activeElement).toBe(inside.at(-1));
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(trigger);
  });

  it('FlowFinish submenu items open the FlowFinish modal with branch name', async () => {
    const openFlowFinish = vi.spyOn(modalStore, 'openFlowFinish');
    const { container } = render(Toolbar);

    async function clickBranchItem(branchName: string) {
      await fireEvent.click(getFlow(container));
      postFromHost('flowStatus', { cli: 'next', initialized: true, config: CLASSIC_FLOW });
      postFromHost('flowBranches', {
          feature: ['feature/login'],
          release: ['release/1.0'],
          hotfix: ['hotfix/2.1'],
        });
      const wrappers = () => [...container.querySelectorAll<HTMLElement>('.flow-submenu-wrapper')];
      await waitFor(() => expect(wrappers()).not.toHaveLength(0));
      expect(container.querySelector('.flow-submenu')).toBeNull();
      for (const wrapper of wrappers()) {
        await fireEvent.mouseEnter(wrapper);
        if (wrapper.textContent?.includes(branchName)) break;
        await fireEvent.mouseLeave(wrapper);
      }
      const target = Array.from(container.querySelectorAll<HTMLButtonElement>('.flow-dropdown-item'))
        .find(i => i.textContent?.trim() === branchName)!;
      await fireEvent.click(target);
    }

    await clickBranchItem('feature/login');
    expect(openFlowFinish).toHaveBeenLastCalledWith('feature', 'feature/login');
    await clickBranchItem('release/1.0');
    expect(openFlowFinish).toHaveBeenLastCalledWith('release', 'release/1.0');
    await clickBranchItem('hotfix/2.1');
    expect(openFlowFinish).toHaveBeenLastCalledWith('hotfix', 'hotfix/2.1');
  });
});

describe('Toolbar — AddRemote modal flow', () => {
  it('submitting AddRemote modal closes it and posts addRemote', async () => {
    const { container } = render(Toolbar);
    // Trigger the no-remotes error path
    await fireEvent.click(getFetch(container));
    await waitUntil(() => document.querySelector('button.primary'));
    // Click "Add Remote" in the error modal
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    await waitFor(() => {
      const inputs = document.querySelectorAll('input.modal-input');
      expect(inputs.length).toBeGreaterThanOrEqual(2);
    });
    const inputs = document.querySelectorAll<HTMLInputElement>('input.modal-input');
    await fireEvent.input(inputs[0], { target: { value: 'upstream' } });
    await fireEvent.input(inputs[1], { target: { value: 'https://github.com/x/y.git' } });
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal button.primary')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'addRemote'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { name: string; url: string } }).payload).toEqual({
      name: 'upstream', url: 'https://github.com/x/y.git',
    });
    // Modal should close after submit
    await waitFor(() => {
      expect(document.querySelector('input.modal-input')).toBeNull();
    });
  });

  it('AddRemote modal X button closes the modal without posting', async () => {
    const { container } = render(Toolbar);
    await fireEvent.click(getFetch(container));
    await waitUntil(() => document.querySelector('button.primary'));
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    await waitUntil(() => document.querySelector('input.modal-input'));
    globalThis.__postedMessages = [];
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.modal .modal-close')!);
    await waitFor(() => {
      expect(document.querySelector('input.modal-input')).toBeNull();
    });
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'addRemote'
    )).toBe(false);
  });
});

describe('Toolbar — stash', () => {
  it('stash button calls modalStore.openStashSave', async () => {
    const openStashSave = vi.spyOn(modalStore, 'openStashSave');
    const { container } = render(Toolbar);
    await fireEvent.click(getStash(container));
    expect(openStashSave).toHaveBeenCalled();
  });
});

describe('Toolbar — repository dropdown path matching (issue #30)', () => {
  it('shows and marks the active repo when its path format differs from the list (Windows)', async () => {
    // List paths come from `git rev-parse --show-toplevel` (forward slashes);
    // the active path comes from VS Code fsPath (backslashes). They must still match.
    uiStore.repos = [
      { path: 'c:/Users/me/alpha', name: 'alpha', type: 'root' },
      { path: 'c:/Users/me/projB', name: 'projB', type: 'root' },
    ];
    uiStore.activeRepo = 'c:\\Users\\me\\projB';

    const { container } = render(Toolbar);
    const name = container.querySelector('.repo-name')?.textContent?.trim();
    // Before the fix this fell back to repos[0] ('alpha').
    expect(name).toBe('projB');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.repo-pill')!);
    expect(container.querySelector('.repo-dropdown-item.active .repo-dropdown-item-name')?.textContent?.trim()).toBe('projB');
  });
});
