import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { SidebarMessage, SidebarRow, SidebarView } from '../../worker/protocol';
import { text } from '../../worker/strings';
import { SidebarModel } from '../model.svelte';
import Sidebar from '../Sidebar.svelte';
import { menus, row } from './fixtures';

const REPO = '/work/repo';
const actions = { toggle: vi.fn(), run: vi.fn(), click: vi.fn(), retry: vi.fn(), chooseServer: vi.fn(async () => null), copy: vi.fn() };
let model: SidebarModel;
let app: ReturnType<typeof mount>;

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 400 });
  model = new SidebarModel();
  app = mount(Sidebar, { target: document.body, props: { model, menus, language: 'en', actions } });
});
afterEach(async () => {
  await unmount(app);
  document.body.replaceChildren();
});

const receive = (message: SidebarMessage) => { model.receive(message); flushSync(); };
const state = (more: Partial<Extract<SidebarMessage, { type: 'sidebar.state' }>> = {}) =>
  receive({ type: 'sidebar.state', repo: REPO, hasUpstream: true, collapsed: ['remotes', 'tags', 'stashes', 'worktrees'], animations: true, ...more });
const rows = (view: SidebarView, list: SidebarRow[], reveal?: string) => receive({ type: 'sidebar.rows', view, rows: list, reveal });
const BRANCHES = [
  row('branch:main', { context: 'branch-current', icon: 'check', description: 'current ↑2' }),
  row('branches/feat', { label: 'feat', context: 'branch-folder', icon: 'folder', open: true, hasCommand: false }),
  row('branch:feat/x', { context: 'branch', label: 'x', depth: 1 }),
];

const tree = () => document.querySelector<HTMLElement>('[role=tree]')!;
const items = () => [...document.querySelectorAll<HTMLElement>('[role=treeitem]')];
const item = (label: string) => items().find(el => el.querySelector('.label')?.textContent === label)!;
const active = () => document.getElementById(tree().getAttribute('aria-activedescendant') ?? '')?.querySelector('.label')?.textContent;
const press = (key: string, more: KeyboardEventInit = {}) => { tree().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })); flushSync(); };
const click = (el: Element) => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); flushSync(); };
const menu = () => [...document.querySelectorAll('[role=menuitem]')].map(el => el.textContent.trim());

describe('the sidebar', () => {
  it('shows the server of an SSH workspace, and lets it be changed', () => {
    const server = { kind: 'ssh' as const, aliases: ['web'], suggested: null, chosen: 'web' };
    state({ server });
    expect(document.querySelector('.server')!.textContent).toContain('web');
    click(document.querySelector('.server button')!);
    expect(actions.chooseServer).toHaveBeenCalledWith(null);
    state();
    expect(document.querySelector('.server')).toBeNull();
    state({ repo: null, server: { ...server, chosen: null } });
    expect(document.querySelector('select')).not.toBeNull();
  });

  it('lets the server be changed when it has the folder but no repository', () => {
    state({ repo: null, message: 'No repository', server: { kind: 'ssh', aliases: [], suggested: null, chosen: 'web' } });
    expect(document.body.textContent).toContain('No repository');
    const button = (key: 'tryAgain' | 'chooseOtherServer') => [...document.querySelectorAll('button')].find(b => b.textContent === text(key, 'en'));
    click(button('chooseOtherServer')!);
    expect(actions.chooseServer).toHaveBeenCalledWith(null);
    state({ repo: null, message: 'No repository' });
    expect(button('tryAgain')).toBeDefined();
    expect(button('chooseOtherServer')).toBeUndefined();
  });

  it('drops the rows of the same path on another machine', () => {
    state({ host: 'ssh:1' });
    rows('branches', BRANCHES);
    state({ host: 'ssh:1', hasUpstream: false });
    expect(item('main')).toBeDefined();
    state({ host: 'ssh:2' });
    expect(item('main')).toBeUndefined();
  });

  it('takes the animations setting for its menus', () => {
    state({ animations: false });
    expect(document.documentElement.classList.contains('no-motion')).toBe(true);
    state();
    expect(document.documentElement.classList.contains('no-motion')).toBe(false);
  });

  it('shows the sections and rows as a tree', () => {
    state();
    rows('branches', BRANCHES);
    expect(items().map(el => el.querySelector('.label')!.textContent)).toEqual(['Branches', 'main', 'feat', 'x', 'Remotes', 'Tags', 'Stashes', 'Worktrees']);
    expect(item('Branches').getAttribute('aria-expanded')).toBe('true');
    expect(item('Remotes').getAttribute('aria-expanded')).toBe('false');
    expect(item('main').hasAttribute('aria-expanded')).toBe(false);
    expect(['Branches', 'main', 'x'].map(l => item(l).getAttribute('aria-level'))).toEqual(['1', '2', '3']);
    expect(item('main').textContent).toContain('current ↑2');
  });

  it('opens and closes sections and folders, and shows a branch in the graph', () => {
    state();
    rows('branches', BRANCHES);
    click(item('Tags'));
    expect(actions.toggle).toHaveBeenLastCalledWith('tags', null, true);
    expect(item('Tags').getAttribute('aria-expanded')).toBe('true');
    click(item('feat'));
    expect(actions.toggle).toHaveBeenLastCalledWith('branches', 'branches/feat', false);
    click(item('x'));
    expect(actions.click.mock.calls).toEqual([['branches', 'branch:feat/x']]);
  });

  it('runs the buttons of a section, with Push or Publish as fits', () => {
    state();
    const labels = () => [...item('Branches').querySelectorAll('button')].map(b => b.getAttribute('aria-label'));
    expect(labels()).toContain('Push');
    click([...item('Branches').querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Fetch')!);
    expect(actions.run.mock.calls).toEqual([['gitGraphPlus.fetch', 'branches', null]]);
    expect(actions.toggle).not.toHaveBeenCalled();
    expect(item('Tags').querySelector('button')).toBeNull();
    state({ hasUpstream: false });
    expect(labels()).not.toContain('Push');
  });

  it('opens the menu of a row with the right button and from the keyboard', async () => {
    state();
    rows('branches', BRANCHES);
    item('x').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
    flushSync();
    expect(menu()).toContain('Rename Branch');
    click([...document.querySelectorAll('[role=menuitem]')].find(el => el.textContent.trim() === 'Rename Branch')!);
    expect(actions.run.mock.calls).toEqual([['gitGraphPlus.renameBranch', 'branches', 'branch:feat/x']]);
    expect(menu()).toEqual([]);

    press('Home');
    press('ArrowDown');
    press('F10', { shiftKey: true });
    await vi.waitFor(() => expect(menu()).not.toEqual([]));
    expect(menu()).not.toContain('Checkout');
  });

  it('moves with the keys of a tree', () => {
    state();
    rows('branches', BRANCHES);
    tree().focus();
    flushSync();
    expect(active()).toBe('Branches');
    press('ArrowDown');
    press('ArrowDown');
    expect(active()).toBe('feat');
    press('ArrowRight');
    expect(active()).toBe('x');
    press('ArrowLeft');
    expect(active()).toBe('feat');
    press('ArrowLeft');
    expect(actions.toggle).toHaveBeenLastCalledWith('branches', 'branches/feat', false);
    press('ArrowUp');
    press('ArrowLeft');
    expect(active()).toBe('Branches');
    press('End');
    expect(active()).toBe('Worktrees');
    // A closed section has nothing to close and no parent to go to.
    press('ArrowLeft');
    expect(active()).toBe('Worktrees');
    press('ArrowRight');
    expect(actions.toggle).toHaveBeenLastCalledWith('worktrees', null, true);
    press('Home');
    press('ArrowDown');
    press('Enter');
    expect(actions.click.mock.calls).toEqual([['branches', 'branch:main']]);
  });

  it('keeps few rows in the page for a long list', () => {
    state({ collapsed: ['remotes', 'stashes', 'worktrees'] });
    rows('tags', Array.from({ length: 10_000 }, (_, i) => row(`tag:v${i}`, { context: 'tag' })));
    expect(items().length).toBeLessThan(100);
    expect(item('v0').getAttribute('aria-setsize')).toBe('10000');
    press('End');
    expect(active()).toBe('Worktrees');
    expect(items().length).toBeLessThan(100);
  });

  it('scrolls to the current branch when it changes, not with every refresh', () => {
    state();
    const many = Array.from({ length: 200 }, (_, i) => row(`branch:b${i}`));
    rows('branches', many, 'branch:b150');
    const at = tree().scrollTop;
    expect(at).toBeGreaterThan(0);
    tree().scrollTop = 0;
    rows('branches', many, 'branch:b150');
    expect(tree().scrollTop).toBe(0);
    rows('branches', many, 'branch:b151');
    expect(tree().scrollTop).toBeGreaterThan(0);
  });

  it('drops the rows of the repository before', () => {
    state();
    rows('branches', BRANCHES);
    state({ repo: '/work/other' });
    expect(item('main')).toBeUndefined();
  });

  it('says why there is nothing to show, and offers to try again', () => {
    state({ repo: null, message: 'No repository' });
    expect(document.querySelector('[role=tree]')).toBeNull();
    expect(document.body.textContent).toContain('No repository');
    const button = document.querySelector('button')!;
    expect(button.textContent.trim()).toBe(text('tryAgain', 'en'));
    click(button);
    expect(actions.retry).toHaveBeenCalledOnce();
  });
});
