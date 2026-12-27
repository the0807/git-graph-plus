import { latestFirst, type RunPage } from './run-list';
import type { PipelineRun, PipelineState, RunsFilter, RunsQuery } from './types';

/** The most requests a page of a search takes: GitHub allows 60 an hour
 *  without a login. The forges take one ref and one status in each. */
const MAX_REQUESTS = 8;

type Match = NonNullable<RunsQuery['match']>;

/** The queries that find the runs of any of `refs` in any of `states`, all of
 *  them being of `kind`. What the answers have too much is left to the caller. */
export function searchQueries(refs: readonly Match[], kind: Match, states: readonly Match[]): RunsQuery[] {
  const ofScopes = refs.length > 0 ? refs.map(ref => ({ ...ref, ...kind })) : [kind];
  if (states.length === 0 || ofScopes.length * states.length > MAX_REQUESTS) return ofScopes.map(match => ({ match }));
  return ofScopes.flatMap(scope => states.map(state => ({ match: { ...scope, ...state } })));
}

const STATES: readonly PipelineState[] = ['passed', 'failed', 'running', 'pending', 'canceled'];
const MAX_REFS = 50;
const MAX_TEXT = 500;

/** A filter from the webview, checked before it becomes requests. */
export function assertFilter({ text, refs, requestsOnly, states }: RunsFilter): RunsFilter {
  const valid = typeof text === 'string' && text.length <= MAX_TEXT && Array.isArray(refs) && refs.length <= MAX_REFS && refs.every(ref => typeof ref === 'string' && ref !== '')
    && Array.isArray(states) && states.every(state => STATES.includes(state));
  if (!valid) throw new Error('Not a filter of pipelines');
  return { text: text.trim(), refs: [...new Set(refs)], requestsOnly: requestsOnly === true, states: STATES.filter(state => states.includes(state)) };
}

/** The runs the forge has for some queries, loaded a page of each at a time. */
export class RunSearch {
  private readonly parts: { query: RunsQuery; page: number; hasMore: boolean; oldest: string }[];
  private readonly found = new Map<string, PipelineRun>();

  /** `from`: the pages that are here already. */
  constructor(queries: readonly RunsQuery[], from: { pages: number; hasMore: boolean } = { pages: 0, hasMore: true }) {
    this.parts = queries.map(query => ({ query, page: from.pages, hasMore: from.hasMore, oldest: '' }));
  }

  async next(list: (query: RunsQuery) => Promise<RunPage>): Promise<void> {
    await Promise.all(this.parts.filter(part => part.hasMore).map(async part => {
      const { runs, hasMore } = await list({ ...part.query, page: part.page + 1 });
      part.page++;
      part.hasMore = hasMore;
      part.oldest = runs.reduce((oldest, run) => (run.startedAt < oldest ? run.startedAt : oldest), runs[0]?.startedAt ?? part.oldest);
      for (const run of runs) this.found.set(run.id, run);
    }));
  }

  /** The latest first. One query's page goes back further than another's: only
   *  as far as all do, or runs would come in between later. */
  get page(): RunPage {
    const open = this.parts.filter(part => part.hasMore);
    const from = open.reduce((latest, part) => (part.oldest > latest ? part.oldest : latest), '');
    return { runs: [...this.found.values()].filter(run => run.startedAt >= from).sort(latestFirst), hasMore: open.length > 0 };
  }
}
