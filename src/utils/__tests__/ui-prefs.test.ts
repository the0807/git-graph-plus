import { describe, it, expect } from 'vitest';
import { DEFAULT_UI_PREFS, resolveUiPrefs } from '../ui-prefs';

describe('resolveUiPrefs', () => {
  it('keeps known values and drops other keys', () => {
    expect(resolveUiPrefs({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status', pipelineListWidth: 400, pipelineListFolded: true, hidePipelineRequests: true, extra: 1 }))
      .toEqual({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status', pipelineListWidth: 400, pipelineListFolded: true, hidePipelineRequests: true });
  });

  it('falls back to the defaults for missing or unknown values and non-objects', () => {
    expect(resolveUiPrefs({ diffMode: 'split', fileSortKey: 3 })).toEqual(DEFAULT_UI_PREFS);
    expect(resolveUiPrefs(undefined)).toEqual(DEFAULT_UI_PREFS);
    expect(resolveUiPrefs('tree')).toEqual(DEFAULT_UI_PREFS);
  });

  it('falls back to the given base, so a partial change keeps the other saved values', () => {
    const base = { diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'name', pipelineListWidth: 300, pipelineListFolded: true, hidePipelineRequests: true } as const;
    expect(resolveUiPrefs({ fileSortKey: 'status', diffMode: 'bogus' }, base))
      .toEqual({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status', pipelineListWidth: 300, pipelineListFolded: true, hidePipelineRequests: true });
  });

  it('keeps the width of the pipeline list usable', () => {
    const width = (value: unknown) => resolveUiPrefs({ pipelineListWidth: value }).pipelineListWidth;
    expect([1, 5000, 300.4, NaN, '300'].map(width)).toEqual([240, 900, 300, 380, 380]);
  });
});
