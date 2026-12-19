import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import FlowFinishModal from '../FlowFinishModal.svelte';
import type { FlowConfig } from '../../../lib/types';

const config: FlowConfig = {
  productionBranch: 'main',
  developBranch: 'develop',
  featurePrefix: 'feature/',
  releasePrefix: 'release/',
  hotfixPrefix: 'hotfix/',
  versionTagPrefix: 'v',
};

const baseProps = {
  flowType: 'feature' as const,
  branchName: 'feature/login',
  config,
  onClose: vi.fn(),
  onFinish: vi.fn(),
};

describe('FlowFinishModal', () => {
  it('lists 3 steps for a feature, and a tag step more for a release or hotfix', () => {
    for (const [flowType, branchName, steps] of [
      ['feature', 'feature/login', 3], ['release', 'release/1.0', 4], ['hotfix', 'hotfix/2.1', 4],
    ] as const) {
      const { container, unmount } = render(FlowFinishModal, { ...baseProps, flowType, branchName });
      const shown = container.querySelectorAll('.flow-step');
      expect(shown.length, flowType).toBe(steps);
      expect(shown[1].querySelector('.codicon-tag') !== null, flowType).toBe(steps === 4);
      unmount();
    }
  });

  it('renders the branch pill', () => {
    const { container } = render(FlowFinishModal, baseProps);
    expect(container.querySelector('.modal-pill--danger')?.textContent).toContain('feature/login');
  });
});
