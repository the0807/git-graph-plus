import { describe, it, expect } from 'vitest';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import { PipelineFilter, refKey } from '../pipeline-filter.svelte';

const runs = [
  run(3, { name: 'Release', ref: 'v1', refKind: 'tag', state: 'failed', title: 'Cut 1.0', actor: 'Bo' }),
  run(2, { ref: 'v1', state: 'running' }),
  run(1, { hash: 'abc123', title: '' }),
];
const shown = (filter: PipelineFilter) => filter.apply(runs, r => r.title || 'Fix typo').map(r => r.id);

describe('PipelineFilter', () => {
  it('finds a run by its name, number, ref, commit or author', () => {
    const filter = new PipelineFilter();
    const found = ['', 'release', '#2', 'v1', 'ABC1', 'typo', 'bo', 'nothing'].map(query => { filter.query = query; return shown(filter); });
    expect(found).toEqual([['3', '2', '1'], ['3'], ['2'], ['3', '2'], ['1'], ['1'], ['3'], []]);
  });

  it('limits them to some refs, telling a tag from a branch of that name, and to states', () => {
    const filter = new PipelineFilter();
    filter.toggleRef(refKey(runs[0]));
    expect(shown(filter)).toEqual(['3']);
    filter.toggleRef(refKey(runs[2]));
    expect([shown(filter), filter.refCount]).toEqual([['3', '1'], 2]);
    filter.toggleRef(refKey(runs[0]));
    expect(shown(filter)).toEqual(['1']);
    filter.toggleRef(refKey(runs[2]));
    expect(filter.active).toBe(false);
    filter.toggleState('running');
    filter.toggleState('failed');
    expect(shown(filter)).toEqual(['3', '2']);
    filter.toggleState('failed');
    expect(shown(filter)).toEqual(['2']);
    filter.reset();
    expect([shown(filter).length, filter.active]).toEqual([3, false]);
  });

  it('shows only the pull requests, or leaves them out, also of a picked branch', () => {
    const filter = new PipelineFilter();
    const mixed = [run(5, { ref: 'ann:main', refKind: 'request' }), run(4, { refKind: 'request' }), ...runs];
    const ids = (requests: PipelineFilter['requests']) => { filter.requests = requests; return filter.apply(mixed, r => r.title).map(r => r.id); };
    expect([ids('only'), ids('hide'), filter.active]).toEqual([['5', '4'], ['3', '2', '1'], true]);
    // Another's branch of that name is not this one.
    filter.toggleRef('branch main');
    expect([ids(null), ids('only'), ids('hide')]).toEqual([['4', '1'], ['4'], ['1']]);
    ids(null);
  });

  it('tells the forge what is picked, but for what it does not know', () => {
    const filter = new PipelineFilter();
    filter.query = 'x';
    filter.requests = 'hide';
    expect(filter.wanted(true)).toBeNull();
    filter.requests = 'only';
    filter.toggleRef('branch v1');
    filter.toggleRef('tag v1');
    filter.toggleState('failed');
    expect(filter.wanted(true)).toEqual({ text: '', refs: ['v1'], requestsOnly: true, states: ['failed'] });
    filter.requests = null;
  });
});
