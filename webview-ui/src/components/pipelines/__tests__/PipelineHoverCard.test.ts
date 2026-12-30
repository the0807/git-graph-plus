import { afterEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import { ready } from '../../../__tests__/pipelines-fixture';
import { pipelineHover } from '../../../lib/stores/pipeline-hover.svelte';
import { pipelineStore } from '../../../lib/stores/pipelines.svelte';
import PipelineHoverCard from '../PipelineHoverCard.svelte';

afterEach(() => { pipelineHover.at = null; });

describe('PipelineHoverCard', () => {
  it('comes from its icon: down from one with room below, else up', async () => {
    pipelineStore.data = ready([run(1, { hash: 'h1' })]);
    const { container } = render(PipelineHoverCard);
    const up = async (top: number) => {
      pipelineHover.at = { hash: 'h1', anchor: new DOMRect(100, top, 16, 16) };
      await tick();
      return container.querySelector('.pipeline-card')!.classList.contains('motion-up');
    };
    expect([await up(100), await up(window.innerHeight - 10)]).toEqual([false, true]);
  });
});
