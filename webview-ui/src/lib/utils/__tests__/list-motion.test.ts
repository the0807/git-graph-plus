import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import { ready } from '../../../__tests__/pipelines-fixture';
import PipelinesView from '../../../components/pipelines/PipelinesView.svelte';
import { pipelineStore } from '../../stores/pipelines.svelte';
import { uiStore } from '../../stores/ui.svelte';

const ROW = 50;
let moved: string[];

beforeEach(() => {
  moved = [];
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return [...this.parentElement!.children].indexOf(this) * ROW;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(4 * ROW);
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, frames) {
    const id = (this as HTMLElement).dataset.run;
    if (id !== undefined) moved.push(`${id} ${(frames as Keyframe[])[0].translate ?? 'new'}`);
    return {} as Animation;
  });
});
afterEach(() => { vi.restoreAllMocks(); uiStore.animations = true; pipelineStore.data = null; });

const arrive = async (...ids: number[]) => { pipelineStore.data = ready(ids.map(id => run(id))); await tick(); };
async function list(...ids: number[]) {
  const { container } = render(PipelinesView);
  await arrive(...ids);
  return container;
}

describe('followArrivals', () => {
  it('slides the rows a new one pushes down, and lets that one come up', async () => {
    await list(2, 1);
    expect(moved).toEqual([]);
    await arrive(3, 2, 1);
    expect(moved).toEqual(['3 new', '2 0 -50px', '1 0 -50px']);
  });

  it('leaves the rows be for a filter, older ones at the end, and another remote', async () => {
    const container = await list(3, 2, 1);
    const type = (value: string) => fireEvent.input(container.querySelector('.search-input')!, { target: { value } });
    await type('commit 1');
    expect(container.querySelectorAll('.run')).toHaveLength(1);
    await type('');
    await arrive(3, 2, 1, 0);
    await arrive(9, 8);
    expect(moved).toEqual([]);
  });

  it('does not move what is out of view, a list scrolled down, or anything with motion off', async () => {
    const container = await list(9, 8, 7, 6, 5, 4, 3);
    const pane = container.querySelector('.list-side .list-pane')!;
    await arrive(10, 9, 8, 7, 6, 5, 4, 3);
    expect(moved).toHaveLength(6);
    moved = [];
    pane.scrollTop = 10;
    await arrive(11, 10, 9);
    pane.scrollTop = 0;
    uiStore.animations = false;
    await arrive(12, 11, 10, 9);
    expect(moved).toEqual([]);
  });
});
