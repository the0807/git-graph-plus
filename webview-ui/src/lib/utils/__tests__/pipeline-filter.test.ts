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

  it('limits them to a ref, telling a tag from a branch of that name, and to states', () => {
    const filter = new PipelineFilter();
    filter.scope = { kind: 'ref', key: refKey(runs[0]) };
    expect(shown(filter)).toEqual(['3']);
    filter.scope = null;
    filter.toggleState('running');
    filter.toggleState('failed');
    expect(shown(filter)).toEqual(['3', '2']);
    filter.toggleState('failed');
    expect(shown(filter)).toEqual(['2']);
    filter.reset();
    expect([shown(filter).length, filter.active]).toEqual([3, false]);
  });

  it('shows only the pull requests, or leaves them out', () => {
    const filter = new PipelineFilter();
    const mixed = [run(2, { ref: 'ann:main', refKind: 'request' }), ...runs];
    const ids = (kind: 'requests' | 'no-requests') => { filter.scope = { kind }; return filter.apply(mixed, r => r.title).map(r => r.ref); };
    expect([ids('requests'), ids('no-requests')]).toEqual([['ann:main'], ['v1', 'v1', 'main']]);
    expect(filter.active).toBe(true);
  });
});
