import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/svelte';
import ModalWarning from '../ModalWarning.svelte';

afterEach(() => cleanup());

describe('ModalWarning', () => {
  it('renders markup from html, as an alert with a warning icon', () => {
    const { container } = render(ModalWarning, { html: 'Delete <strong>main</strong>' });
    const p = container.querySelector('p.modal-warning')!;
    expect(p.getAttribute('role')).toBe('alert');
    expect(p.querySelector('.codicon-warning')).not.toBeNull();
    expect(p.querySelector('strong')?.textContent).toBe('main');
  });

  it('keeps text as text, so a branch like a<b> is not markup', () => {
    const { container } = render(ModalWarning, { text: 'Branch a<b> exists' });
    expect(container.querySelector('p span')?.textContent).toBe('Branch a<b> exists');
    expect(container.querySelector('b')).toBeNull();
  });

  it('takes an info icon, a status role and an extra class for a note', () => {
    const { container } = render(ModalWarning, { text: 'note', icon: 'info', role: 'status', class: 'extra' });
    const p = container.querySelector('p')!;
    expect(p.getAttribute('role')).toBe('status');
    expect(p.classList.contains('extra')).toBe(true);
    expect(p.querySelector('.codicon-info')).not.toBeNull();
  });
});
