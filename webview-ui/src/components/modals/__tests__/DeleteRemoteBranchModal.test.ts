import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import DeleteRemoteBranchModal from '../DeleteRemoteBranchModal.svelte';
import { rangeRequests } from './commit-range.helpers';

const baseProps = { remote: 'origin', branchName: 'feat', onClose: vi.fn(), onDelete: vi.fn() };

describe('DeleteRemoteBranchModal', () => {
  it('renders remote/branch combination in a danger pill, not inside the description HTML', () => {
    const { container } = render(DeleteRemoteBranchModal, baseProps);
    expect(container.querySelector('.modal-context-card .modal-pill--danger')?.textContent).toContain('origin/feat');
    expect(container.querySelector('.modal-desc')?.innerHTML).not.toContain('origin/feat');
  });
});

it('lists the commits only the remote branch has', () => {
  render(DeleteRemoteBranchModal, baseProps);
  expect(rangeRequests()).toEqual([{ kind: 'onlyOn', refs: ['refs/remotes/origin/feat'] }]);
});
