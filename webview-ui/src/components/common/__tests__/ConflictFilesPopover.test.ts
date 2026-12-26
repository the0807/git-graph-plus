import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import ConflictFilesPopover from '../ConflictFilesPopover.svelte';

// Trigger content shared across tests.
const trigger = createRawSnippet(() => ({
  render: () => `<span class="trigger-label">Merge conflict in 2 file(s)</span>`,
}));

function renderPopover(props: { files: string[] }) {
  return render(ConflictFilesPopover, { props: { ...props, children: trigger } });
}

describe('ConflictFilesPopover', () => {
  it('renders the trigger content', () => {
    const { container } = renderPopover({ files: ['src/a.ts', 'src/b.ts'] });
    expect(container.querySelector('.trigger-label')?.textContent).toBe('Merge conflict in 2 file(s)');
  });

  it('does not show the popover until hovered', () => {
    const { container } = renderPopover({ files: ['src/a.ts'] });
    expect(container.querySelector('.conflict-files-popover')).toBeNull();
  });

  it('lists every conflicting file on hover', async () => {
    const { container } = renderPopover({ files: ['src/a.ts', 'src/nested/b.ts'] });
    await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);

    const items = container.querySelectorAll('.conflict-files-popover__item');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('src/a.ts');
    expect(items[1].textContent).toContain('src/nested/b.ts');
  });

  it('comes up from a trigger with no room below', async () => {
    const { container } = renderPopover({ files: ['src/a.ts'] });
    const el = container.querySelector('.conflict-files-trigger')!;
    el.getBoundingClientRect = () => new DOMRect(10, window.innerHeight - 20, 100, 16);
    await fireEvent.mouseEnter(el);
    expect(container.querySelector('.conflict-files-popover')!.classList).toContain('motion-up');
  });

  it('shows the title in the header without duplicating the count', async () => {
    const { container } = renderPopover({ files: ['src/a.ts', 'src/b.ts', 'src/c.ts'] });
    await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);

    const header = container.querySelector('.conflict-files-popover__header')!;
    expect(header.textContent).toContain('Conflicting files');
    // The count already lives in the trigger label, so it must not be repeated here.
    expect(header.textContent).not.toContain('3');
  });

  it('never shows a popover when there are no files', async () => {
    const { container } = renderPopover({ files: [] });
    await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);
    expect(container.querySelector('.conflict-files-popover')).toBeNull();
  });

  it('hides the popover after the trigger is left', async () => {
    vi.useFakeTimers();
    try {
      const { container } = renderPopover({ files: ['src/a.ts'] });
      await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);
      expect(container.querySelector('.conflict-files-popover')).not.toBeNull();

      await fireEvent.mouseLeave(container.querySelector('.conflict-files-trigger')!);
      await vi.advanceTimersByTimeAsync(300);
      expect(container.querySelector('.conflict-files-popover')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses the shared tooltip action on file items instead of a native title', async () => {
    vi.useFakeTimers();
    try {
      const { container } = renderPopover({ files: ['src/very/long/path/to/a.ts'] });
      await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);
      const item = container.querySelector('.conflict-files-popover__item')!;
      // No native title attribute — the shared tooltip system handles it.
      expect(item.getAttribute('title')).toBeNull();
      await fireEvent.mouseEnter(item);
      vi.advanceTimersByTime(500);
      expect(document.body.querySelector('.vsg-tooltip')?.textContent).toBe('src/very/long/path/to/a.ts');
    } finally {
      vi.useRealTimers();
      document.body.innerHTML = '';
    }
  });

  it('keeps the popover open while it is hovered', async () => {
    vi.useFakeTimers();
    try {
      const { container } = renderPopover({ files: ['src/a.ts'] });
      await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);
      await fireEvent.mouseLeave(container.querySelector('.conflict-files-trigger')!);
      // Mouse moved onto the popover before the close timer fired.
      await fireEvent.mouseEnter(container.querySelector('.conflict-files-popover')!);
      await vi.advanceTimersByTimeAsync(300);
      expect(container.querySelector('.conflict-files-popover')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens on keyboard focus too', async () => {
    const { container } = renderPopover({ files: ['a.ts'] });
    const trigger = container.querySelector<HTMLElement>('.conflict-files-trigger')!;
    expect(trigger.tabIndex).toBe(0);
    await fireEvent.focus(trigger);
    expect(document.querySelector('.conflict-files-popover')).not.toBeNull();
  });

  it('Esc closes just the popover and marks the key handled, so the modal stays open', async () => {
    const { container } = renderPopover({ files: ['a.ts'] });
    await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    await Promise.resolve();
    expect(document.querySelector('.conflict-files-popover')).toBeNull();
  });

  it('toggles the list with Enter or Space and closes it with Esc, from the keyboard', async () => {
    const { container } = renderPopover({ files: ['src/a.ts'] });
    const trigger = container.querySelector<HTMLElement>('.conflict-files-trigger')!;
    const isOpen = () => document.querySelector('.conflict-files-popover') !== null;
    await fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(isOpen()).toBe(true);
    await fireEvent.keyDown(trigger, { key: ' ' });
    expect(isOpen()).toBe(false);
    await fireEvent.keyDown(trigger, { key: 'Enter' });
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    trigger.dispatchEvent(esc);
    await Promise.resolve();
    expect(isOpen()).toBe(false);
    // The modal around it keeps its Esc for itself.
    expect(esc.defaultPrevented).toBe(true);
  });
});

