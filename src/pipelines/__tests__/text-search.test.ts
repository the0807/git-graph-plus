import { describe, expect, it } from 'vitest';
import { refsLike, TextSearch } from '../text-search';
import type { PipelineApi, RunsQuery } from '../types';
import { run } from './run-fixture';

const FILTER = { text: 'login', refs: [], requestsOnly: false, states: [] };
const hash = (n: number) => String(n).padStart(40, '0');

function forge() {
  const asked: string[] = [];
  const api = {
    queriesFor: ({ refs, states }) => (refs.length > 0 ? refs.map(branch => ({ match: { branch } })) : [{ match: { status: states.join() } }]),
    listRuns: async ({ match, page }: RunsQuery) => { asked.push(`${match!.branch ?? 'all'} ${page}`); return { runs: [], hasMore: !match!.branch }; },
    runsOfCommits: async hashes => { asked.push(`${hashes.length} commits`); return hashes.map(h => run(Number(h), { title: '' })); },
  } as Partial<PipelineApi> as PipelineApi;
  return { api, asked };
}

describe('refsLike', () => {
  it('has the text itself, as its branch may be gone, and the likeliest names', () => {
    expect(refsLike('log', ['a/log', 'main', 'Login'])).toEqual(['log', 'Login', 'a/log']);
    expect(refsLike('fix login', ['main'])).toEqual([]);
    expect(refsLike('a', Array.from({ length: 20 }, (_, i) => `a${i}`))).toHaveLength(5);
  });
});

describe('TextSearch', () => {
  const commits = Array.from({ length: 50 }, (_, i) => ({ hash: hash(50 - i), subject: `login ${50 - i}` }));

  it('asks for the runs of commits and refs, then for more commits and all runs', async () => {
    const { api, asked } = forge();
    const search = new TextSearch(api, { filter: FILTER, names: [], commits, listed: { pages: 2, hasMore: true } });
    await search.next(api);
    expect(asked).toEqual(['login 1', '40 commits']);
    // GitHub gives no titles with them.
    expect([search.page.runs[0].title, search.page.hasMore]).toEqual(['login 50', true]);
    asked.length = 0;
    await search.next(api);
    expect(asked).toEqual(['10 commits', 'all 3']);
    expect(search.page.runs).toHaveLength(50);
  });

  it('looks for what other filters want at once, and for no refs but the picked ones', async () => {
    const { api, asked } = forge();
    await new TextSearch(api, { filter: { ...FILTER, refs: ['dev'] }, names: ['login'], commits: [], listed: { pages: 1, hasMore: true } }).next(api);
    expect(asked).toEqual(['dev 1']);
  });

  it('asks for no refs when a text can name none', async () => {
    const { api, asked } = forge();
    await new TextSearch(api, { filter: { ...FILTER, text: 'fix login' }, names: [], commits: [], listed: { pages: 1, hasMore: true } }).next(api);
    expect(asked).toEqual([]);
  });
});
