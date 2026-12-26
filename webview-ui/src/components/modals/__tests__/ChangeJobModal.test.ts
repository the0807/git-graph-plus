import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { JobAction, PipelineForge, PipelineRun } from '../../../../../src/pipelines/types';
import ChangeJobModal from '../ChangeJobModal.svelte';

const text = (forge: PipelineForge, action: JobAction, change: Partial<PipelineRun> = {}) =>
  render(ChangeJobModal, { run: run(1, change), forge, job: { id: '5', name: 'unit tests' }, action, onClose: () => {}, onConfirm: () => {} }).container.textContent!;

describe('ChangeJobModal', () => {
  it('names the job, and says that GitHub runs those that depend on it too', () => {
    expect(text('github', 'rerun')).toContain('unit tests');
    expect(text('github', 'rerun')).toContain('depend on it');
    expect(text('gitlab', 'rerun')).not.toContain('depend on it');
  });

  it('warns that a job of a tag may deploy again, not when it is canceled', () => {
    const tag = { ref: 'v1', refKind: 'tag' } as const;
    expect(text('gitlab', 'rerun', tag)).toContain('deploy');
    expect(text('gitlab', 'cancel', tag)).not.toContain('deploy');
    expect(text('gitlab', 'rerun')).not.toContain('deploy');
  });
});
