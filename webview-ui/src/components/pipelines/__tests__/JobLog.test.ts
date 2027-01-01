import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { JobLogText, PipelineJob, PipelineState } from '../../../../../src/pipelines/types';
import { uiPrefs } from '../../../lib/stores/uiPrefs.svelte';
import { LogView } from '../../../lib/utils/log-view.svelte';
import JobLog from '../JobLog.svelte';
import { logSource } from './log-source.svelte';

const LINE = 20, HEAD = 32, HEIGHT = 400;
const at = (second: number) => `2026-01-01T00:00:0${second}Z`;
const text = (count: number, change: Partial<JobLogText> = {}): JobLogText => ({ lines: Array.from({ length: count }, (_, i) => `line ${i}`), truncated: false, errors: [], markedErrors: [], marks: [], colors: [], ...change });
const job = (state: PipelineState, steps: PipelineState[] = []): PipelineJob => ({
  id: '1', name: 'a', stage: null, state, allowFailure: false, queuedAt: null, startedAt: null, finishedAt: null, url: '',
  steps: steps.map((state, i) => ({ name: `step ${i}`, state, startedAt: at(i), finishedAt: at(state === 'canceled' ? i : i + 1) })),
});
const marks = (...lines: number[]): JobLogText['marks'] => lines.map((line, i) => ({ line, at: at(i), kind: 'run' }));

/** Renders it 400px high: 20 lines. */
async function show(log: JobLogText | null, of: PipelineJob) {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return Number.parseFloat(this.querySelector<HTMLElement>('.log-lines')?.style.height ?? '0');
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(HEIGHT);
  const source = logSource(log, of);
  const view = new LogView(() => source);
  const { container, unmount } = render(JobLog, { view, name: 'test', now: 0 });
  await tick();
  return {
    container, view, source, unmount,
    box: container.querySelector<HTMLElement>('.log')!,
    height: () => Number.parseFloat(container.querySelector<HTMLElement>('.log-lines')!.style.height),
    heads: () => [...container.querySelectorAll<HTMLElement>('.log-lines .step-head')],
    current: () => container.querySelector('.log-line.current .text')?.textContent,
  };
}

describe('JobLog', () => {
  it('opens the step that failed, at its error', async () => {
    const { box, view, container, height, current } = await show(text(300, { errors: [250], marks: marks(0, 100, 200) }), job('failed', ['passed', 'passed', 'failed']));
    expect(height()).toBe(3 * HEAD + 100 * LINE);
    expect([[...view.folded], container.querySelector('.stuck')!.textContent!.trim()]).toEqual([[0, 1], expect.stringMatching(/^step 2/)]);
    expect(current()).toBe('line 250');
    expect(box.scrollTop).toBeCloseTo(3 * HEAD + 50 * LINE - HEIGHT / 3);
  });

  it('shows the steps alone of a job that passed, and the lines of one that is clicked', async () => {
    const { heads, height, container } = await show(text(300, { marks: marks(0, 100, 200) }), job('passed', ['passed', 'passed', 'passed']));
    expect(height()).toBe(3 * HEAD);
    await fireEvent.click(heads()[1]);
    expect(height()).toBe(3 * HEAD + 100 * LINE);
    expect(container.querySelector('.log-line .text')!.textContent).toBe('line 100');
    await fireEvent.click(heads()[1]);
    expect(height()).toBe(3 * HEAD);
  });

  it('has a step without output as text, and all of them before there is a log', async () => {
    const steps = job('running', ['passed', 'canceled', 'running']);
    const { heads, source } = await show(null, steps);
    expect(heads().map(h => h.tagName)).toEqual(['DIV', 'DIV', 'DIV']);
    source.log = text(10, { marks: [{ line: 0, at: at(0), kind: 'run' }, { line: 5, at: at(2), kind: 'run' }] });
    await tick();
    expect(heads().map(h => h.tagName)).toEqual(['BUTTON', 'DIV', 'BUTTON']);
  });

  it('keeps the head of the step in view at the top', async () => {
    const { box, container, view } = await show(text(300, { marks: marks(0, 100) }), job('passed', ['passed', 'passed']));
    const stuck = () => container.querySelector('.stuck')?.textContent!.trim() ?? null;
    view.toggle(0);
    await tick();
    expect(stuck()).toBeNull();
    box.scrollTop = 50 * LINE;
    await fireEvent.scroll(box);
    expect(stuck()).toMatch(/^step 0/);
    // Folded from there, its head is where it was.
    await fireEvent.click(container.querySelector('.stuck button')!);
    expect([view.folded.has(0), box.scrollTop, stuck()]).toEqual([true, 0, null]);
  });

  it('keeps the focus on the head that was folded at the top', async () => {
    const { box, container, view, heads } = await show(text(300, { marks: marks(0, 100) }), job('passed', ['passed', 'passed']));
    view.toggle(0);
    await tick();
    box.scrollTop = 50 * LINE;
    await fireEvent.scroll(box);
    const stuck = container.querySelector<HTMLElement>('.stuck button')!;
    stuck.focus();
    await fireEvent.click(stuck);
    await tick();
    expect(document.activeElement).toBe(heads()[0]);
  });

  it('shows the end without steps, unless an error is why the job failed', async () => {
    for (const [log, state, top] of [
      [text(1000), 'passed', 980 * LINE], [text(1000, { errors: [500] }), 'passed', 980 * LINE], [text(1000, { errors: [500] }), 'running', 980 * LINE],
      [text(1000), 'failed', 980 * LINE], [text(1000, { errors: [500] }), 'failed', 500 * LINE - HEIGHT / 3],
    ] as const) {
      const { box, unmount } = await show(log, job(state));
      expect(box.scrollTop).toBeCloseTo(top);
      unmount();
    }
  });

  it('follows a running log only while its end is in view', async () => {
    const { box, source } = await show(text(100), job('running'));
    expect(box.scrollTop).toBe(80 * LINE);
    source.log = text(150);
    await tick();
    expect(box.scrollTop).toBe(130 * LINE);
    box.scrollTop = 200;
    await fireEvent.scroll(box);
    source.log = text(200);
    await tick();
    expect(box.scrollTop).toBe(200);
  });

  it('keeps what was folded and searched for as more of the log comes', async () => {
    const { view, source, height } = await show(text(20, { marks: marks(0, 10) }), job('running', ['passed', 'running']));
    expect([...view.folded]).toEqual([0]);
    view.search('line 1', 0);
    await tick();
    source.log = text(30, { marks: marks(0, 10) });
    await tick();
    expect([view.query, view.match, view.matches.length]).toEqual(['line 1', 0, 11]);
    expect(height()).toBe(2 * HEAD + 30 * LINE);
  });

  it('draws a part of a long log, wrapped or not', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(700);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(76 + 7 * 10);
    const { container, height } = await show({ ...text(0), lines: Array<string>(100_000).fill('0123456789abcde') }, job('passed'));
    const drawn = () => container.querySelectorAll('.log-line').length;
    expect([drawn() > 20, drawn() <= 100, height()]).toEqual([true, true, 100_000 * LINE]);
    uiPrefs.wrapLogLines = true;
    await tick();
    await tick();
    expect([drawn() > 20, drawn() <= 100, height()]).toEqual([true, true, 200_000 * LINE]);
    const shown = [...container.querySelectorAll('.log-line')].slice(0, 2).map(l => [l.querySelector('.line-number')!.textContent !== '', l.querySelector('.text')!.textContent]);
    expect(shown).toEqual([[true, '0123456789'], [false, 'abcde']]);
  });

  describe('with lines that wrap', () => {
    // Each line takes two rows. The page is only as high as it is drawn.
    const long = (count: number, change: Partial<JobLogText>) => ({ ...text(0), lines: Array<string>(count).fill('0123456789abcde'), ...change });
    const scrollTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!;
    const open = async (wrap: boolean) => {
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(700);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(76 + 7 * 10);
      const tops = new WeakMap<Element, number>();
      Object.defineProperty(Element.prototype, 'scrollTop', {
        ...scrollTop, get(this: Element) { return tops.get(this) ?? 0; },
        set(this: Element, top: number) { tops.set(this, Math.max(0, Math.min(top, this.scrollHeight - HEIGHT))); },
      });
      uiPrefs.wrapLogLines = wrap;
      const shown = await show(long(3000, { errors: [2500] }), job('failed'));
      await tick();
      return shown;
    };
    afterEach(() => { uiPrefs.wrapLogLines = false; Object.defineProperty(Element.prototype, 'scrollTop', scrollTop); });

    it('opens at the error', async () => {
      expect((await open(true)).box.scrollTop).toBeCloseTo(2500 * 2 * LINE - HEIGHT / 3);
    });

    it('keeps what was in view as that changes', async () => {
      const { box } = await open(false);
      expect(box.scrollTop).toBeCloseTo(2500 * LINE - HEIGHT / 3);
      uiPrefs.wrapLogLines = true;
      await tick();
      await tick();
      expect(box.scrollTop).toBeCloseTo(2500 * 2 * LINE - HEIGHT / 3);
      box.scrollTop = 1000 * 2 * LINE;
      await fireEvent.scroll(box);
      uiPrefs.wrapLogLines = false;
      await tick();
      await tick();
      expect(box.scrollTop).toBe(1000 * LINE);
    });
  });

  it('draws the colors, what was found, and where both are', async () => {
    const { container, view } = await show(text(3, { lines: ['plain', 'green text', '<b>'], errors: [2], colors: [[1, 0, 5, 3 + 32]] }), job('failed'));
    view.search('en t', 0);
    await tick();
    expect([...container.querySelectorAll('.log-line:nth-child(2) .text span')].map(s => [s.textContent, s.className.replace(/ ?svelte-\S+/, '')])).toEqual([['gre', 'c3 bold'], ['en', 'c3 bold match current-match'], [' t', 'match current-match']]);
    expect(container.querySelector('b')).toBeNull();
    expect([...container.querySelectorAll('.ruler span')].map(s => s.classList.contains('match') ? 'match' : 'error')).toEqual(['error', 'match']);
  });
});
