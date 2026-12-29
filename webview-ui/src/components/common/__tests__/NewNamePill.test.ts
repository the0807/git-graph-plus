import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/svelte';
import NewNamePill from '../NewNamePill.svelte';

describe('NewNamePill', () => {
  const base = { role: 'target', icon: 'git-branch', placeholder: 'New branch' } as const;

  it('says what is made until it has a name', async () => {
    const { container, rerender } = render(NewNamePill, { ...base, name: '' });
    const pill = container.querySelector('.modal-pill--target')!;
    expect(pill.textContent).toBe('New branch');
    expect(pill.querySelector('.unnamed')).not.toBeNull();

    await rerender({ ...base, name: 'fix-login' });
    expect(pill.textContent).toBe('fix-login');
    expect(pill.querySelector('.unnamed')).toBeNull();
  });

  it('keeps the prefix out of what is faint', () => {
    const { container } = render(NewNamePill, { ...base, placeholder: 'name', prefix: 'feature/', name: '' });
    expect(container.querySelector('.modal-pill-text')!.textContent).toBe('feature/name');
    expect(container.querySelector('.unnamed')!.textContent).toBe('name');
  });
});
