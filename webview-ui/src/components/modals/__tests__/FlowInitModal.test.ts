import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import FlowInitModal from '../FlowInitModal.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';

const baseProps = { onClose: vi.fn(), onInit: vi.fn() };

beforeEach(() => {
  branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'a' }];
});

describe('FlowInitModal', () => {
  it('says which branches will be created, as the names are typed', async () => {
    const { container } = render(FlowInitModal, baseProps);
    const created = () => [...container.querySelectorAll('input')].filter(i => i.hasAttribute('aria-describedby')).map(i => i.id);
    expect(created()).toEqual(['flow-develop']);
    expect(container.querySelector('#flow-develop-new')?.textContent).toBe("Will be created from 'main'");
    await fireEvent.click(container.querySelector('[data-value="gitlab"]')!);
    expect(created()).toEqual(['flow-production', 'flow-staging']);
  });

  it('default submit ships the standard git-flow defaults', async () => {
    const onInit = vi.fn();
    const { container } = render(FlowInitModal, { ...baseProps, onInit });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onInit).toHaveBeenCalledWith({
      workflow: 'classic',
      branches: { production: 'main', develop: 'develop' },
      prefixes: { feature: 'feature/', bugfix: 'bugfix/', release: 'release/', hotfix: 'hotfix/', support: 'support/' },
      versionTagPrefix: '',
    });
  });

  it('asks and sends only what the chosen workflow has', async () => {
    const onInit = vi.fn();
    const { container } = render(FlowInitModal, { ...baseProps, onInit });
    await fireEvent.input(container.querySelector('#flow-versiontag')!, { target: { value: 'v' } });
    await fireEvent.click(container.querySelector('[data-value="gitlab"]')!);
    expect([...container.querySelectorAll('input')].map(i => i.id))
      .toEqual(['flow-production', 'flow-staging', 'flow-main', 'flow-feature', 'flow-hotfix']);
    await fireEvent.click(container.querySelector('button.primary')!);
    expect(onInit).toHaveBeenLastCalledWith({
      workflow: 'gitlab',
      branches: { production: 'production', staging: 'staging', main: 'main' },
      prefixes: { feature: 'feature/', hotfix: 'hotfix/' },
      versionTagPrefix: '',
    });

    await fireEvent.click(container.querySelector('[data-value="github"]')!);
    await fireEvent.click(container.querySelector('button.primary')!);
    expect(onInit).toHaveBeenLastCalledWith({
      workflow: 'github', branches: { main: 'main' }, prefixes: { feature: 'feature/' }, versionTagPrefix: '',
    });
  });

  it('Enter in a field submits, but not the Enter that ends an IME composition', async () => {
    const onInit = vi.fn();
    const { container } = render(FlowInitModal, { ...baseProps, onInit });
    const field = container.querySelector<HTMLInputElement>('#flow-hotfix')!;
    await fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    expect(onInit).not.toHaveBeenCalled();
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect(onInit).toHaveBeenCalledTimes(1);
  });

  it('edited values propagate into the payload', async () => {
    branchStore.branches = [{ name: 'trunk', current: true, ahead: 0, behind: 0, hash: 'a' }];
    const onInit = vi.fn();
    const { container } = render(FlowInitModal, { ...baseProps, onInit });
    const inputs = container.querySelectorAll<HTMLInputElement>('input.modal-input');
    await fireEvent.input(inputs[0], { target: { value: 'trunk' } });  // production
    await fireEvent.input(inputs[1], { target: { value: 'dev' } });    // develop
    await fireEvent.input(inputs[7], { target: { value: 'v' } });      // version tag prefix
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    const arg = onInit.mock.calls[0][0];
    expect(arg.branches.production).toBe('trunk');
    expect(arg.branches.develop).toBe('dev');
    expect(arg.versionTagPrefix).toBe('v');
  });

  it('primary disabled when production or develop is blank', async () => {
    const { container } = render(FlowInitModal, baseProps);
    const inputs = container.querySelectorAll<HTMLInputElement>('input.modal-input');
    await fireEvent.input(inputs[0], { target: { value: '   ' } });
    const primary = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(primary.disabled).toBe(true);
  });
});
