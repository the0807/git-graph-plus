import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { PipelineForge, PipelineRun, RerunScope } from '../../../../../src/pipelines/types';
import RerunPipelineModal from '../RerunPipelineModal.svelte';

async function show(scopes: RerunScope[], change: Partial<PipelineRun> = {}, forge: PipelineForge = 'github') {
  const onConfirm = vi.fn();
  const { container } = render(RerunPipelineModal, { run: run(1, change), forge, scopes, failed: 1, total: 4, onClose: () => {}, onConfirm });
  await fireEvent.click(container.querySelector('.color-select-btn')!);
  const options = [...container.querySelectorAll<HTMLElement>('.color-select-option')];
  return {
    options: options.map(o => o.textContent!.trim()),
    pick: (i: number) => fireEvent.click(options[i]),
    notes: () => container.querySelector('.modal-warning')?.textContent!.trim() ?? '',
    confirm: async () => { await fireEvent.click(container.querySelector('button.primary')!); return onConfirm.mock.calls as unknown[][]; },
  };
}

describe('RerunPipelineModal', () => {
  it('runs only the failed jobs unless told otherwise', async () => {
    const modal = await show(['failed', 'all']);
    expect(modal.options).toEqual(['Failed jobs only (1)', 'All jobs (4)']);
    expect(await modal.confirm()).toEqual([['failed']]);
  });

  it('runs all where nothing failed', async () => {
    const modal = await show(['all']);
    expect(modal.options).toEqual(['All jobs (4)']);
    expect(await modal.confirm()).toEqual([['all']]);
  });

  it('warns that all jobs of a tag may deploy again', async () => {
    const modal = await show(['failed', 'all'], { ref: 'v1', refKind: 'tag' });
    expect(modal.notes()).toBe('');
    await modal.pick(1);
    expect(modal.notes()).toContain('v1');
    expect(modal.notes()).toContain('deploy');
  });

  it('says that a new GitLab pipeline runs on what the branch is at now', async () => {
    const modal = await show(['failed', 'all'], {}, 'gitlab');
    expect(modal.options[1]).toBe('New pipeline');
    await modal.pick(1);
    expect(modal.notes()).toContain('current commit of main');
  });
});
