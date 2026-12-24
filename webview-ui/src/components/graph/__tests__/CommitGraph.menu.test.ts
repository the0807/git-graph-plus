import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { modalStore } from '../../../lib/stores/modals.svelte';
import { renderCommitGraph, makeCommit, makeGraphData } from './CommitGraph.helpers';

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

describe('CommitGraph context menu', () => {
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
});
