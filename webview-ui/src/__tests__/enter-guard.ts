import { expect, type Mock } from 'vitest';
import { fireEvent } from '@testing-library/svelte';

/**
 * A destructive action runs only on a deliberate click: its button is not
 * focused when the modal opens, and Enter on the dialog (Modal's fallback,
 * which presses a `.primary` button) leaves a `.danger-btn` alone.
 */
export async function expectEnterDoesNotRun(container: HTMLElement, action: Mock): Promise<void> {
  const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(document.activeElement?.classList.contains('danger-btn')).toBe(false);
  await fireEvent.keyDown(dialog, { key: 'Enter' });
  expect(action).not.toHaveBeenCalled();
  // It is there to click, so the guard isn't passing on a missing button.
  expect(container.querySelector('.form-actions .danger-btn')).not.toBeNull();
}
