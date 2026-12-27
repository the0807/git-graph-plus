import { describe, expect, it } from 'vitest';
import { assertFilter, RunSearch, searchQueries } from '../run-search';
import type { PipelineRun, RunsQuery } from '../types';
import { run } from './run-fixture';

const FILTER = { text: '', refs: [], requestsOnly: false, states: [] };

describe('searchQueries', () => {
  it('asks for each ref in each state, but for refs only when that takes too many requests', () => {
    const refs = [{ branch: 'a' }, { branch: 'b' }];
    expect(searchQueries(refs, {}, [{ status: 'x' }]).map(q => q.match)).toEqual([{ branch: 'a', status: 'x' }, { branch: 'b', status: 'x' }]);
    expect(searchQueries(refs, {}, Array.from({ length: 5 }, (_, i) => ({ status: `${i}` }))).map(q => q.match)).toEqual(refs);
    expect(searchQueries([], { event: 'e' }, [{ status: 'x' }]).map(q => q.match)).toEqual([{ event: 'e', status: 'x' }]);
  });
});

describe('assertFilter', () => {
  it('takes only what the webview can ask for', () => {
    expect(assertFilter({ ...FILTER, states: ['failed', 'passed'] }).states).toEqual(['passed', 'failed']);
    expect(() => assertFilter({ ...FILTER, states: ['x' as 'failed'] })).toThrow();
    expect(() => assertFilter({ ...FILTER, refs: [''] })).toThrow();
  });
});

describe('RunSearch', () => {
  it('goes back only as far as all its queries do, so that none come in between later', async () => {
    const pages: Record<string, PipelineRun[][]> = { busy: [[run(90), run(80)], [run(70), run(10)]], quiet: [[run(85), run(20)]] };
    const asked: string[] = [];
    const list = async ({ match, page = 1 }: RunsQuery) => {
      const { branch } = match!;
      asked.push(`${branch} ${page}`);
      return { runs: pages[branch][page - 1], hasMore: page < pages[branch].length };
    };
    const search = new RunSearch([{ match: { branch: 'busy' } }, { match: { branch: 'quiet' } }]);
    await search.next(list);
    expect([search.page.runs.map(r => r.id), search.page.hasMore]).toEqual([['90', '85', '80'], true]);
    await search.next(list);
    expect([search.page.runs.map(r => r.id), search.page.hasMore]).toEqual([['90', '85', '80', '70', '20', '10'], false]);
    expect(asked).toEqual(['busy 1', 'quiet 1', 'busy 2']);
  });
});
