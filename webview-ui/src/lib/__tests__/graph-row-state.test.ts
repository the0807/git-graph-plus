import { describe, it, expect } from 'vitest';
import { rowStateClasses, type RowStateContext } from '../graph-row-state';
import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';

function ctx(over: Partial<RowStateContext> = {}): RowStateContext {
  return {
    hoveredHash: null,
    contextMenuHash: null,
    focusRingHash: null,
    jumpOrigin: null,
    selectedCommitHash: null,
    selectedSet: new Set(),
    multiSelectArmed: false,
    comparing: false,
    compareRef1: null,
    compareRef2: null,
    searchMatchedHashes: null,
    searchNavigateHash: null,
    currentBranchCommits: new Set(['a']),
    bisectActive: false,
    bisectBadCommit: null,
    bisectStartBad: null,
    bisectStartGood: null,
    bisectCulpritHash: null,
    flashing: new Set(),
    arriving: new Set(),
    ...over,
  };
}

const on = (classes: Record<string, boolean>) => Object.keys(classes).filter(k => classes[k]).sort();

describe('rowStateClasses', () => {
  it('sets nothing for a plain row on the current branch', () => {
    expect(on(rowStateClasses({ hash: 'a' }, ctx()))).toEqual([]);
  });

  it('marks a row off the current branch, but never the uncommitted row', () => {
    expect(on(rowStateClasses({ hash: 'b' }, ctx()))).toEqual(['other-branch']);
    expect(on(rowStateClasses({ hash: UNCOMMITTED_HASH }, ctx()))).toEqual([]);
  });

  it('takes the selection from the multi-selection when there is one', () => {
    expect(rowStateClasses({ hash: 'a' }, ctx({ selectedCommitHash: 'a', selectedSet: new Set(['b']) })).selected).toBe(false);
    expect(rowStateClasses({ hash: 'a' }, ctx({ selectedCommitHash: 'a' })).selected).toBe(true);
  });

  it('splits rows into compare base and compare mode while multi-select is armed', () => {
    const c = ctx({ multiSelectArmed: true, selectedSet: new Set(['a']) });
    expect(on(rowStateClasses({ hash: 'a' }, c))).toEqual(['compare-base', 'selected']);
    expect(on(rowStateClasses({ hash: 'c' }, { ...c, currentBranchCommits: new Set(['c']) }))).toEqual(['compare-mode']);
  });

  it('dims rows a search did not match and drops the branch dimming', () => {
    const c = ctx({ searchMatchedHashes: new Set(['a']) });
    expect(on(rowStateClasses({ hash: 'a' }, c))).toEqual(['search-match']);
    expect(on(rowStateClasses({ hash: 'b' }, c))).toEqual(['search-dim']);
  });

  it('marks bisect picking and the culprit by prefix', () => {
    const c = ctx({ bisectBadCommit: 'bad', bisectCulpritHash: 'a1' });
    expect(on(rowStateClasses({ hash: 'bad' }, { ...c, currentBranchCommits: new Set(['bad']) }))).toEqual(['bisect-bad']);
    expect(on(rowStateClasses({ hash: 'a1b2' }, { ...c, currentBranchCommits: new Set(['a1b2']) }))).toEqual(['bisect-culprit', 'bisect-mode']);
  });

  it('flashes and fades in the rows asked for', () => {
    const c = ctx({ flashing: new Set(['a']), arriving: new Set(['a']) });
    expect(on(rowStateClasses({ hash: 'a' }, c))).toEqual(['row-arrival', 'row-flash']);
    expect(rowStateClasses({ hash: 'b' }, c)['row-flash']).toBe(false);
  });

  it('marks a reflog-only row unreachable', () => {
    expect(rowStateClasses({ hash: 'a', unreachable: true }, ctx()).unreachable).toBe(true);
  });
});
