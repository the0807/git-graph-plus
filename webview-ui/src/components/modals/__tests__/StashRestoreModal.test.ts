import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import StashRestoreModal from '../StashRestoreModal.svelte';

const base = {
  index: 0,
  message: 'WIP',
  paths: ['src/a.ts', 'src/b.ts'],
  onClose: vi.fn(),
  onRestore: vi.fn(),
};

describe('StashRestoreModal', () => {
  it('shows the paths as a labelled list, one row per file', () => {
    const { container } = render(StashRestoreModal, { ...base });
    const list = container.querySelector('ul.modal-list')!;
    expect(list.previousElementSibling?.textContent).toBe('Files to restore');
    expect(Array.from(list.querySelectorAll('.modal-list-row'), row => row.textContent?.trim())).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('names the stash by its message, or stash@{n} without one', () => {
    const { container, rerender } = render(StashRestoreModal, base);
    const card = () => container.querySelector('.modal-context-card')?.textContent;
    expect(card()).toContain(base.message);
    rerender({ message: '' });
    flushSync();
    expect(card()).toContain('stash@{0}');
  });
});
