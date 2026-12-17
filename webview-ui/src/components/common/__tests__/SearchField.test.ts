import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import SearchField from '../SearchField.svelte';

const trailing = createRawSnippet(() => ({ render: () => '<span class="search-count">3</span>' }));

describe('SearchField', () => {
  it('renders the placeholder and what the caller puts after the input', () => {
    const { container } = render(SearchField, { value: '', placeholder: 'Search', noResults: false, children: trailing });
    expect(container.querySelector<HTMLInputElement>('.search-input')!.placeholder).toBe('Search');
    expect(container.querySelector('.search-row .search-count')?.textContent).toBe('3');
  });

  it('marks the field when the query matched nothing', () => {
    const { container } = render(SearchField, { value: 'x', placeholder: '', noResults: true });
    expect(container.querySelector('.search-row.no-results')).not.toBeNull();
  });

  it('calls oninput as the user types', async () => {
    const oninput = vi.fn();
    const { container } = render(SearchField, { value: '', placeholder: '', noResults: false, oninput });
    await fireEvent.input(container.querySelector('.search-input')!, { target: { value: 'abc' } });
    expect(oninput).toHaveBeenCalledOnce();
  });
});
