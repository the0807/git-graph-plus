import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import PushModal from '../PushModal.svelte';
import { rangeRequests } from './commit-range.helpers';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const baseProps = {
  branchName: 'main',
  hasUpstream: true,
  upstream: 'origin/main',
  remotes: [{ name: 'origin' }],
  initialRemote: 'origin',
  onClose: vi.fn(),
  onPush: vi.fn(),
};

describe('PushModal — push up to a commit', () => {
  const commit = { hash: 'c0ffee1234', abbreviatedHash: 'c0ffee1', subject: 'second' };

  it('shows the commit as the source and hides the all-tags option', () => {
    const { container } = render(PushModal, { ...baseProps, hasUpstream: false, upstream: '', commit });
    expect(container.querySelector('.modal-pill--source')!.textContent).toContain('c0ffee1');
    expect(container.querySelector('.modal-desc')!.textContent).toContain('c0ffee1');
    expect(container.textContent).toContain('Set as upstream (track origin/main)');
    expect(container.textContent).not.toContain('Push all tags');
  });

  it('sets the upstream of a new branch by default, as a push of the branch does, but never pushes all tags', async () => {
    defaultsStore.current.push = { force: 'none', setUpstream: true, allTags: true };
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, hasUpstream: false, upstream: '', commit, onPush });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith(expect.objectContaining({ setUpstream: true, allTags: false }));
  });
});

describe('PushModal — payload composition', () => {
  it('default click on a tracked branch pushes to its upstream (bare push, no -u)', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, onPush });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith({
      forceMode: 'none',
      setUpstream: false,
      remote: 'origin',
      allTags: false,
      toUpstream: true,
    });
  });

  it('default click on an untracked branch creates the tracking ref', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, hasUpstream: false, upstream: '', onPush });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith({
      forceMode: 'none',
      setUpstream: true,
      remote: 'origin',
      allTags: false,
      toUpstream: false,
    });
  });

  it('names the remote for a branch that tracks a local one, and leaves its upstream alone', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, branchName: 'feat', upstream: 'feature/x', upstreamIsLocal: true, onPush });
    expect(container.querySelector('.modal-pill--target')!.textContent).toContain('origin/feat');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith(expect.objectContaining({ remote: 'origin', toUpstream: false, setUpstream: false }));
  });

  it('toggling allTags propagates into the payload', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, onPush });
    // Find the allTags checkbox by adjacent label text.
    const labels = container.querySelectorAll('label.modal-checkbox');
    let allTagsBox: HTMLInputElement | null = null;
    for (const lbl of labels) {
      if (lbl.textContent?.toLowerCase().includes('all tags')) {
        allTagsBox = lbl.querySelector('input[type="checkbox"]');
        break;
      }
    }
    expect(allTagsBox).not.toBeNull();
    await fireEvent.click(allTagsBox!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush.mock.calls[0][0].allTags).toBe(true);
  });
});

describe('PushModal — force mode XOR', () => {
  function findForceBoxes(container: HTMLElement) {
    // force-with-lease and force are sibling labels — distinguish by the
    // adjacent --flag badge text rather than label copy (which is i18n'd).
    const labels = container.querySelectorAll('label.modal-checkbox');
    let withLease: HTMLInputElement | null = null;
    let force: HTMLInputElement | null = null;
    for (const lbl of labels) {
      const flag = lbl.querySelector('.modal-flag-badge')?.textContent ?? '';
      const box = lbl.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (flag === '--force-with-lease') withLease = box;
      else if (flag === '--force') force = box;
    }
    return { withLease, force };
  }

  it('ticking --force-with-lease unticks --force (mutually exclusive)', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, onPush });
    const { withLease, force } = findForceBoxes(container);
    expect(withLease).not.toBeNull();
    expect(force).not.toBeNull();

    await fireEvent.click(force!);
    await fireEvent.click(withLease!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);

    expect(onPush.mock.calls[0][0].forceMode).toBe('with-lease');
  });

  it('--force makes push a danger button that Enter does not press', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, onPush });
    const { force } = findForceBoxes(container);
    await fireEvent.click(force!);
    expect(container.querySelector('button.primary')).toBeNull();
    await fireEvent.keyDown(container.querySelector<HTMLElement>('[role="dialog"]')!, { key: 'Enter' });
    expect(onPush).not.toHaveBeenCalled();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onPush.mock.calls[0][0].forceMode).toBe('force');
  });

  it('clicking the same force option twice clears it (toggle off)', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...baseProps, onPush });
    const { withLease } = findForceBoxes(container);
    await fireEvent.click(withLease!);
    await fireEvent.click(withLease!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush.mock.calls[0][0].forceMode).toBe('none');
  });

  it('warning panel appears for --force and changes wording vs --force-with-lease', async () => {
    const { container } = render(PushModal, { ...baseProps });
    const { withLease, force } = findForceBoxes(container);
    // No warning initially.
    expect(container.querySelector('.modal-warning')).toBeNull();

    await fireEvent.click(withLease!);
    const leaseWarning = container.querySelector('.modal-warning')?.textContent ?? '';
    expect(leaseWarning.length).toBeGreaterThan(0);

    // Switching to --force replaces the warning with the harsher one.
    await fireEvent.click(force!);
    const forceWarning = container.querySelector('.modal-warning')?.textContent ?? '';
    expect(forceWarning.length).toBeGreaterThan(0);
    expect(forceWarning).not.toBe(leaseWarning);
  });
});

describe('PushModal — initializes from defaultsStore', () => {
  it('force-with-lease checkbox is checked when store sets force=with-lease', () => {
    defaultsStore.current.push = { force: 'with-lease', setUpstream: true, allTags: false };
    const { container } = render(PushModal, { ...baseProps });
    const labels = container.querySelectorAll('label.modal-checkbox');
    let withLeaseBox: HTMLInputElement | null = null;
    for (const lbl of labels) {
      if (lbl.querySelector('.modal-flag-badge')?.textContent === '--force-with-lease') {
        withLeaseBox = lbl.querySelector<HTMLInputElement>('input[type="checkbox"]');
        break;
      }
    }
    expect(withLeaseBox).not.toBeNull();
    expect(withLeaseBox!.checked).toBe(true);
  });
});

describe('PushModal — setUpstream visibility', () => {
  it('shows the "set as upstream" checkbox only when hasUpstream=false', () => {
    const withUpstream = render(PushModal, { ...baseProps, hasUpstream: true });
    const beforeLabels = Array.from(withUpstream.container.querySelectorAll('label.modal-checkbox'))
      .map(l => l.textContent ?? '');
    expect(beforeLabels.some(t => /set as upstream/i.test(t))).toBe(false);
    withUpstream.unmount();

    const without = render(PushModal, { ...baseProps, hasUpstream: false });
    const labels = Array.from(without.container.querySelectorAll('label.modal-checkbox'))
      .map(l => l.textContent ?? '');
    expect(labels.some(t => /set as upstream/i.test(t))).toBe(true);
  });
});

describe('PushModal — choosing a remote (#68)', () => {
  const multi = {
    ...baseProps,
    remotes: [{ name: 'origin' }, { name: 'gitlab' }],
    remoteBranches: ['origin/main'],
  };

  function trackingLabel(container: HTMLElement): HTMLLabelElement | undefined {
    return Array.from(container.querySelectorAll<HTMLLabelElement>('label.modal-checkbox'))
      .find(l => /upstream|tracking/i.test(l.textContent ?? ''));
  }

  async function pickRemote(container: HTMLElement, name: string) {
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const option = Array.from(container.querySelectorAll<HTMLElement>('.color-select-option'))
      .find(o => (o.querySelector('.label')?.textContent ?? o.textContent ?? '').trim().startsWith(name));
    expect(option).toBeDefined();
    await fireEvent.click(option!);
  }

  it('keeps the target pill in the card and puts the remote selector below it', async () => {
    const { container } = render(PushModal, multi);
    const card = container.querySelector('.modal-context-card')!;
    expect(card.querySelector('.modal-pill--target')!.textContent).toContain('origin/main');
    expect(card.querySelector('.color-select')).toBeNull();
    expect(container.querySelector('.modal-form-group .color-select')).not.toBeNull();

    // The pill follows the selection.
    await pickRemote(container, 'gitlab');
    expect(card.querySelector('.modal-pill--target')!.textContent).toContain('gitlab/main');
  });

  it('has no remote selector with a single remote', () => {
    const { container } = render(PushModal, baseProps);
    expect(container.querySelector('.color-select')).toBeNull();
  });

  it('defaults to the upstream remote even when initialRemote differs', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...multi, upstream: 'gitlab/main', initialRemote: 'origin', onPush });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush.mock.calls[0][0]).toMatchObject({ remote: 'gitlab', toUpstream: true });
  });

  it('picking another remote pushes there explicitly and offers (unticked) upstream retargeting', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...multi, onPush });
    expect(trackingLabel(container)).toBeUndefined();

    await pickRemote(container, 'gitlab');
    const label = trackingLabel(container);
    expect(label).toBeDefined();
    expect(label!.textContent).toContain('gitlab/main');
    expect(label!.querySelector<HTMLInputElement>('input')!.checked).toBe(false);

    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush.mock.calls[0][0]).toMatchObject({ remote: 'gitlab', toUpstream: false, setUpstream: false });
  });

  it('ticking "set as upstream" on another remote sends setUpstream=true', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...multi, onPush });
    await pickRemote(container, 'gitlab');
    await fireEvent.click(trackingLabel(container)!.querySelector('input')!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush.mock.calls[0][0]).toMatchObject({ remote: 'gitlab', toUpstream: false, setUpstream: true });
  });

  it('falls back to the first remote when initialRemote does not exist', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, {
      ...baseProps, hasUpstream: false, upstream: '', remotes: [{ name: 'gitlab' }], initialRemote: 'origin', onPush,
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush.mock.calls[0][0].remote).toBe('gitlab');
  });
});

describe('PushModal — an upstream of another name', () => {
  const renamed = { ...baseProps, branchName: 'renamed', upstream: 'origin/main', remoteBranches: ['origin/main'] };
  const push = async (props: object) => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...renamed, ...props, onPush });
    const box = [...container.querySelectorAll('label.modal-checkbox')].find(l => /set as upstream/i.test(l.textContent ?? ''))?.querySelector('input');
    return { target: container.querySelector('.modal-pill--target')!.textContent!.trim(), box, confirm: async () => {
      await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
      return onPush.mock.calls[0][0] as object;
    } };
  };

  it('is published under its own name (#97), and keeps its upstream if the user says so', async () => {
    defaultsStore.current.push = { force: 'none', setUpstream: true, allTags: false };
    const first = await push({});
    expect([first.target, first.box?.checked]).toEqual(['new (origin/renamed)', true]);
    expect(await first.confirm()).toMatchObject({ remote: 'origin', toUpstream: false, setUpstream: true });
    const second = await push({});
    await fireEvent.click(second.box!);
    expect(await second.confirm()).toMatchObject({ remote: 'origin', toUpstream: false, setUpstream: false });
  });

  it('goes where push.default sends it, leaving the upstream alone', async () => {
    const upstream = await push({ gitPushTarget: 'origin/main' });
    expect([upstream.target, upstream.box]).toEqual(['origin/main', undefined]);
    expect(rangeRequests().at(-1)).toEqual({ kind: 'between', from: 'refs/remotes/origin/main', to: 'HEAD' });
    expect(await upstream.confirm()).toMatchObject({ toUpstream: true, setUpstream: false });
    const current = await push({ gitPushTarget: 'origin/renamed' });
    expect([current.target, current.box]).toEqual(['new (origin/renamed)', undefined]);
    expect(await current.confirm()).toMatchObject({ toUpstream: true, setUpstream: false });
  });
});

describe('PushModal — commits to push', () => {
  it('lists what the upstream lacks, up to the pushed commit', async () => {
    render(PushModal, { ...baseProps, remoteBranches: ['origin/main'] });
    expect(rangeRequests().at(-1)).toEqual({ kind: 'between', from: 'refs/remotes/origin/main', to: 'HEAD' });
    const commit = { hash: 'c0ffee1234', abbreviatedHash: 'c0ffee1', subject: 'second' };
    render(PushModal, { ...baseProps, remoteBranches: ['origin/main'], commit });
    expect(rangeRequests().at(-1)).toEqual({ kind: 'between', from: 'refs/remotes/origin/main', to: 'c0ffee1234' });
  });

  it('lists what no ref of the remote has when the push creates the branch, and follows the chosen remote', async () => {
    const { container } = render(PushModal, {
      ...baseProps, remotes: [{ name: 'origin' }, { name: 'gitlab' }], remoteBranches: ['origin/main'],
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const option = Array.from(container.querySelectorAll<HTMLElement>('.color-select-option'))
      .find(o => (o.textContent ?? '').trim().startsWith('gitlab'));
    await fireEvent.click(option!);
    expect(rangeRequests().at(-1)).toEqual({ kind: 'notOnRemote', remote: 'gitlab', to: 'HEAD' });
  });
});

describe('PushModal — upstream tag', () => {
  const targetText = (c: HTMLElement) => c.querySelector('.modal-pill--target')!.textContent!.trim();

  it('leaves the tag off with a single remote, where the upstream is the only choice', () => {
    const { container } = render(PushModal, baseProps);
    expect(targetText(container)).toBe('origin/main');
  });

  it('marks the tracked branch when other remotes could be picked', () => {
    const { container } = render(PushModal, { ...baseProps, remotes: [{ name: 'origin' }, { name: 'fork' }] });
    expect(targetText(container)).toBe('origin/main (upstream)');
  });
});

describe('PushModal — a push remote other than the upstream (remote.pushDefault)', () => {
  const fork = {
    ...baseProps, branchName: 'feature', upstream: 'origin/main',
    remotes: [{ name: 'origin' }, { name: 'fork' }], pushRemote: 'fork',
  };

  it('targets it under the own name and leaves the upstream alone', async () => {
    const onPush = vi.fn();
    const { container } = render(PushModal, { ...fork, onPush });
    expect(container.querySelector('.modal-pill--target')!.textContent).toContain('fork/feature');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith(expect.objectContaining({ remote: 'fork', toUpstream: false, setUpstream: false }));
  });

  it("names the upstream's remote when that is picked, since a bare push goes to the fork", async () => {
    const onPush = vi.fn();
    const { container, findByRole } = render(PushModal, { ...fork, onPush });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    await fireEvent.click(await findByRole('option', { name: /origin/ }));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onPush).toHaveBeenCalledWith(expect.objectContaining({ remote: 'origin', toUpstream: false }));
  });
});
