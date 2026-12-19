import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import FlowFinishModal from '../FlowFinishModal.svelte';
import { CLASSIC_FLOW, GITHUB_FLOW } from '../../../__tests__/flow-config';

const handlers = { onClose: vi.fn(), onFinish: vi.fn() };

describe('FlowFinishModal', () => {
  it('lists the steps with their branches and the tag without the branch prefix', () => {
    const { container } = render(FlowFinishModal, {
      ...handlers, flowType: 'release', branchName: 'release/1.0', config: CLASSIC_FLOW, topic: CLASSIC_FLOW.topics.release!,
    });
    const pills = [...container.querySelectorAll('.flow-step')]
      .map(step => [...step.querySelectorAll('.modal-pill-text')].map(p => p.textContent));
    expect(pills).toEqual([['release/1.0', 'main'], ['v1.0'], ['main', 'develop'], ['release/1.0']]);
  });

  it('points to pull requests only in a workflow built around them', () => {
    for (const [config, hinted] of [[CLASSIC_FLOW, false], [GITHUB_FLOW, true]] as const) {
      const { container, unmount } = render(FlowFinishModal, {
        ...handlers, flowType: 'feature', branchName: 'feature/x', config, topic: config.topics.feature!,
      });
      expect(/pull or merge requests/.test(container.textContent ?? '')).toBe(hinted);
      unmount();
    }
  });
});
