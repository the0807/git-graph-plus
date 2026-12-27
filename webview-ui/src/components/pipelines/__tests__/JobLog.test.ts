import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { JobLogText, PipelineStep } from '../../../../../src/pipelines/types';
import JobLog from '../JobLog.svelte';

const text = (count: number, errors: number[] = []): JobLogText => ({ lines: Array.from({ length: count }, (_, i) => `line ${i}`), truncated: false, errors, markedErrors: [], marks: [] });

/** Renders it 380px high: 20 lines of 19px. */
async function show(log: JobLogText, state: 'passed' | 'failed' | 'running' = 'passed', starts: number[] = []) {
  const steps = starts.map((_, i): PipelineStep => ({ name: `step ${i}`, state: 'passed', startedAt: null, finishedAt: null }));
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return Number.parseFloat(this.querySelector<HTMLElement>('.log-lines')?.style.height ?? '0');
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(380);
  const view = render(JobLog, { log, name: 'test', state, steps, starts, pickedStep: null, now: 0 });
  await tick();
  const box = view.container.querySelector<HTMLElement>('.log')!;
  return {
    ...view, box,
    current: () => view.container.querySelector('.log-line.current .text')?.textContent,
    button: (name: string) => view.container.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!,
  };
}
const BOTTOM = (count: number) => count * 19 - 380;

describe('JobLog', () => {
  it('goes to the first error, and round through the others', async () => {
    const { box, current, button, container } = await show(text(1000, [500, 700]), 'failed');
    expect(current()).toBe('line 500');
    expect(box.scrollTop).toBeGreaterThan(400 * 19);
    await fireEvent.click(button('Next error'));
    expect([current(), container.querySelector('.error-count')!.textContent!.trim()]).toEqual(['line 700', 'Error 2 of 2']);
    await fireEvent.click(button('Next error'));
    expect(current()).toBe('line 500');
    await fireEvent.click(button('Previous error'));
    expect(current()).toBe('line 700');
  });

  it('shows the end, unless an error is why the job failed', async () => {
    for (const [log, state] of [[text(1000), 'passed'], [text(1000, [500]), 'passed'], [text(1000, [500]), 'running'], [text(1000), 'failed']] as const) {
      const { box, unmount } = await show(log, state);
      expect(box.scrollTop).toBe(BOTTOM(1000));
      unmount();
    }
  });

  it('counts in a job that passed only the errors GitHub marks', async () => {
    const { container, current, button, rerender } = await show(text(100, [10, 20, 30]), 'running');
    const count = () => container.querySelector('.error-count')?.textContent!.trim();
    await fireEvent.click(button('Previous error'));
    expect(count()).toBe('Error 3 of 3');
    await rerender({ log: { ...text(100, [10, 20, 30]), markedErrors: [20] }, state: 'passed' });
    expect([count(), current()]).toEqual(['Error 1 of 1', 'line 20']);
    await rerender({ log: text(100, [10, 20, 30]) });
    expect([count(), container.querySelector('.log-line.error')]).toEqual([undefined, null]);
  });

  it('draws at most 200 lines of a long log', async () => {
    const { container } = await show(text(100_000));
    const count = container.querySelectorAll('.log-line').length;
    expect(count).toBeGreaterThan(20);
    expect(count).toBeLessThanOrEqual(200);
  });

  it('follows a running log only while its end is in view', async () => {
    const { box, rerender } = await show(text(100), 'running');
    expect(box.scrollTop).toBe(BOTTOM(100));
    await rerender({ log: text(150) });
    await tick();
    expect(box.scrollTop).toBe(BOTTOM(150));
    box.scrollTop = 190;
    await fireEvent.scroll(box);
    await rerender({ log: text(200) });
    await tick();
    expect(box.scrollTop).toBe(190);
  });

  it('folds the steps, and opens the one an error is in', async () => {
    const { box, button, container, current } = await show(text(300, [250]), 'failed', [0, 100, 200]);
    const heads = () => [...container.querySelectorAll<HTMLElement>('.step-head')];
    const height = () => container.querySelector<HTMLElement>('.log-lines')!.style.height;
    expect(height()).toBe(`${303 * 19}px`);
    await fireEvent.click(button('Collapse all steps'));
    expect(height()).toBe(`${3 * 19}px`);
    expect(heads().map(h => [h.textContent!.trim(), h.getAttribute('aria-expanded')])).toEqual([['step 0', 'false'], ['step 1', 'false'], ['step 2', 'false']]);
    await fireEvent.click(heads()[0]);
    expect(height()).toBe(`${103 * 19}px`);
    await fireEvent.click(button('Next error'));
    expect(current()).toBe('line 250');
    expect(height()).toBe(`${203 * 19}px`);
    expect(box.scrollTop).toBeGreaterThan(130 * 19);
    await fireEvent.click(button('Collapse all steps'));
    await fireEvent.click(button('Expand all steps'));
    expect(height()).toBe(`${303 * 19}px`);
  });

  it('has nothing to fold without steps', async () => {
    const { button, container } = await show(text(10));
    expect([button('Collapse all steps'), container.querySelector('.step-head')]).toEqual([null, null]);
  });

  it('copies the log and says when it is only the end of one', async () => {
    const { button, container } = await show({ ...text(2), truncated: true });
    await fireEvent.click(button('Copy log'));
    expect(globalThis.__postedMessages.at(-1)!.data).toEqual({ type: 'copyToClipboard', payload: { text: 'line 0\nline 1' } });
    expect(container.textContent).toContain('only its last 2 MB');
  });
});
