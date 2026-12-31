import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import PullModal from '../PullModal.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';

const baseProps = {
  upstream: 'origin/main',
  branch: 'main',
  onClose: vi.fn(),
  onPull: vi.fn(),
};

function findFlagBox(container: HTMLElement, flag: string): HTMLInputElement {
  const labels = container.querySelectorAll('label.modal-checkbox');
  for (const lbl of labels) {
    if (lbl.querySelector('.modal-flag-badge')?.textContent === flag) {
      return lbl.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    }
  }
  throw new Error(`flag ${flag} not found`);
}

describe('PullModal — payload composition', () => {
  it('rebases without a stash by default, and passes either flag toggled', async () => {
    const onPull = vi.fn();
    const { container } = render(PullModal, { ...baseProps, onPull });
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    await fireEvent.click(submit);
    await fireEvent.click(findFlagBox(container, '--rebase'));
    await fireEvent.click(submit);
    await fireEvent.click(findFlagBox(container, '--rebase'));
    await fireEvent.click(findFlagBox(container, '--autostash'));
    await fireEvent.click(submit);
    expect(onPull.mock.calls.map(c => c[0])).toEqual([
      { rebase: true, stash: false }, { rebase: false, stash: false }, { rebase: true, stash: true },
    ]);
  });
});

describe('PullModal — initializes from defaultsStore', () => {
  it('rebase checkbox is unchecked and stash checkbox is checked when store sets rebase=false, stash=true', () => {
    defaultsStore.current.pull = { rebase: false, stash: true };
    const { container } = render(PullModal, { ...baseProps });
    const rebaseBox = findFlagBox(container, '--rebase');
    const stashBox = findFlagBox(container, '--autostash');
    expect(rebaseBox.checked).toBe(false);
    expect(stashBox.checked).toBe(true);
  });
});

describe('PullModal — a branch of another worktree', () => {
  it('names the folder it changes, and has no choice but a fast-forward', () => {
    const worktree = { ref: 'feat', path: '/home/u/wt/feat', displayPath: '~/wt/feat', isMain: false };
    const { container } = render(PullModal, { ...baseProps, upstream: 'origin/feat', branch: 'feat', worktree });
    expect(container.querySelector('.folder-path')?.textContent).toBe('~/wt/feat');
    expect(container.querySelector('.modal-pill--target .codicon-worktree')).not.toBeNull();
    expect(container.querySelectorAll('input, .icon-btn[aria-label="Copy Path"]')).toHaveLength(0);
  });
});

describe('PullModal — context card', () => {
  it('renders the upstream and current branch pills', () => {
    const { container } = render(PullModal, baseProps);
    const text = container.querySelector('.modal-context-card')?.textContent ?? '';
    expect(text).toContain('origin/main');
    expect(text).toContain('main');
  });
});
