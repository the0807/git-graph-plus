import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import FlowStartModal from '../FlowStartModal.svelte';

const baseProps = {
  flowType: 'feature' as const,
  prefix: 'feature/',
  baseBranch: 'develop',
  onClose: vi.fn(),
  onStart: vi.fn(),
};

describe('FlowStartModal', () => {
  it('does not start on the Enter that ends an IME composition', async () => {
    const onStart = vi.fn();
    const { container } = render(FlowStartModal, { ...baseProps, onStart });
    const input = container.querySelector<HTMLInputElement>('.flow-name')!;
    await fireEvent.input(input, { target: { value: '로그인' } });
    await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onStart).not.toHaveBeenCalled();
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledWith('로그인');
  });

  it('blocks a name git would refuse as a branch, saying why', async () => {
    const onStart = vi.fn();
    const { container } = render(FlowStartModal, { ...baseProps, onStart });
    const input = container.querySelector<HTMLInputElement>('.flow-name')!;
    await fireEvent.input(input, { target: { value: 'bad name' } });
    expect(container.querySelector('.modal-warning')).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
  });

  it('needs a name, shown as a placeholder until then, and passes it trimmed', async () => {
    const onStart = vi.fn();
    const { container } = render(FlowStartModal, { ...baseProps, onStart });
    const submit = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(submit.disabled).toBe(true);
    expect(container.querySelector('.modal-pill--target')?.textContent).toContain('feature/...');
    await fireEvent.input(container.querySelector<HTMLInputElement>('.flow-name')!, { target: { value: '  login  ' } });
    await fireEvent.click(submit);
    expect(onStart).toHaveBeenCalledWith('login');
  });

  it('renders the prefix in the inline pill before the input', () => {
    const { container } = render(FlowStartModal, { ...baseProps, prefix: 'release/' });
    expect(container.querySelector('.flow-prefix')?.textContent?.trim()).toBe('release/');
  });
});
