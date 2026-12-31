import { describe, it, expect } from 'vitest';
import { DEFAULT_UI_PREFS, resolveUiPrefs } from '../ui-prefs';

describe('resolveUiPrefs', () => {
  it('keeps known values and drops other keys', () => {
    expect(resolveUiPrefs({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status', pipelineListWidth: 400, pipelineJobsWidth: 350, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 }, extra: 1 }))
      .toEqual({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status', pipelineListWidth: 400, pipelineJobsWidth: 350, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 } });
  });

  it('falls back to the defaults for missing or unknown values and non-objects', () => {
    expect(resolveUiPrefs({ diffMode: 'split', fileSortKey: 3 })).toEqual(DEFAULT_UI_PREFS);
    expect(resolveUiPrefs(undefined)).toEqual(DEFAULT_UI_PREFS);
    expect(resolveUiPrefs('tree')).toEqual(DEFAULT_UI_PREFS);
  });

  it('falls back to the given base, so a partial change keeps the other saved values', () => {
    const base = { diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'name', pipelineListWidth: 300, pipelineJobsWidth: 350, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 } } as const;
    expect(resolveUiPrefs({ fileSortKey: 'status', diffMode: 'bogus' }, base))
      .toEqual({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'status', pipelineListWidth: 300, pipelineJobsWidth: 350, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 } });
  });

  it('keeps the widths of the lists of pipelines and jobs usable', () => {
    const width = (value: unknown) => resolveUiPrefs({ pipelineListWidth: value }).pipelineListWidth;
    expect([1, 5000, 320.4, NaN, '300'].map(width)).toEqual([220, 900, 320, 240, 240]);
    const jobs = (value: unknown) => resolveUiPrefs({ pipelineJobsWidth: value }).pipelineJobsWidth;
    expect([1, 5000, 320.4, NaN].map(jobs)).toEqual([200, 700, 320, 280]);
  });

  it('keeps the widths of the graph columns usable, and which ones fit their content', () => {
    const columns = (value: unknown) => resolveUiPrefs({ graphColumns: value }).graphColumns;
    expect(columns({ author: 1, hash: 5000, date: 120.4 })).toEqual({ author: 50, hash: 400, date: 120 });
    expect(columns({ author: '200', hash: NaN })).toEqual({ author: null, hash: null, date: null });
    expect(columns('wide')).toEqual({ author: null, hash: null, date: null });
  });
});
