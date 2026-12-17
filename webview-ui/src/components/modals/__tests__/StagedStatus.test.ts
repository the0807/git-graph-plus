import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/svelte';
import StagedStatus from '../StagedStatus.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';

beforeEach(() => i18n.setLocale('en'));
afterEach(() => cleanup());

function status(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>('.modal-status')!;
}

describe('StagedStatus', () => {
  it('shows a neutral spinner while counting', () => {
    const { container } = render(StagedStatus, { stagedCount: null });
    const el = status(container);
    expect(el.querySelector('.spinner')).not.toBeNull();
    expect(el.textContent).toContain('Checking staged changes');
    expect(el.classList.contains('is-warning')).toBe(false);
    expect(el.classList.contains('is-success')).toBe(false);
  });

  it('warns when nothing is staged', () => {
    const { container } = render(StagedStatus, { stagedCount: 0 });
    const el = status(container);
    expect(el.classList.contains('is-warning')).toBe(true);
    expect(el.querySelector('.codicon-warning')).not.toBeNull();
    expect(el.textContent).toContain('No staged changes');
  });

  it('shows the count as a success', () => {
    const { container } = render(StagedStatus, { stagedCount: 3 });
    const el = status(container);
    expect(el.classList.contains('is-success')).toBe(true);
    expect(el.querySelector('.codicon-check.modal-status-check')).not.toBeNull();
    expect(el.textContent).toContain('3 staged');
  });

  it('shows a neutral note instead of the count when one is given', () => {
    const { container } = render(StagedStatus, { stagedCount: 0, note: { icon: 'edit', text: 'Message only' } });
    const el = status(container);
    expect(el.classList.contains('is-warning')).toBe(false);
    expect(el.classList.contains('is-success')).toBe(false);
    expect(el.querySelector('.codicon-edit')).not.toBeNull();
    expect(el.textContent).toContain('Message only');
    expect(el.textContent).not.toContain('No staged changes');
  });

  it('shows the note even while still counting', () => {
    const { container } = render(StagedStatus, { stagedCount: null, note: { icon: 'info', text: 'Only the message' } });
    const el = status(container);
    expect(el.querySelector('.spinner')).toBeNull();
    expect(el.querySelector('.codicon-info')).not.toBeNull();
  });
});
