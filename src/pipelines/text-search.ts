import { latestFirst, type RunPage } from './run-list';
import { RunSearch } from './run-search';
import type { PipelineApi, PipelineRun, RunsFilter } from './types';

/** Refs asked for by name, each with a request. */
const MAX_NAMES = 5;
/** Commits asked for at a time: one query on GitHub. */
const COMMITS_PER_PAGE = 40;

/** The branches and tags a text may mean, the likeliest first. The text itself
 *  too: runs outlive their branch. */
export function refsLike(text: string, names: readonly string[]): string[] {
  const wanted = text.toLowerCase();
  const rank = (name: string) => (name.toLowerCase().startsWith(wanted) ? 0 : 1);
  const matches = names.filter(name => name.toLowerCase().includes(wanted)).sort((a, b) => rank(a) - rank(b));
  return [...new Set([...(/\s/.test(text) ? [] : [text]), ...matches])].slice(0, MAX_NAMES);
}

export interface CommitSubject {
  hash: string;
  subject: string;
}

interface Sources {
  filter: RunsFilter;
  /** The remote's branches and tags. */
  names: readonly string[];
  /** The commits with the text in their subject or hash, the latest first. */
  commits: readonly CommitSubject[];
  /** What the list has of all runs. */
  listed: { pages: number; hasMore: boolean };
}

/**
 * The runs that may have a text. No forge finds runs by one, but it has those
 * of a ref and of a commit. What else a text can mean (a workflow, a number, a
 * person) only shows in the runs themselves, so asking for more goes on through
 * all of them.
 */
export class TextSearch {
  private readonly refs: RunSearch | null;
  private readonly all: RunSearch;
  private readonly found = new Map<string, PipelineRun>();
  private readonly limited: boolean;
  private asked = 0;
  private started = false;

  constructor(api: PipelineApi, private readonly sources: Sources) {
    const { filter, names, listed } = sources;
    this.limited = filter.refs.length > 0 || filter.requestsOnly || filter.states.length > 0;
    const refs = filter.refs.length > 0 ? [] : refsLike(filter.text, names);
    this.refs = refs.length > 0 ? new RunSearch(api.queriesFor({ ...filter, refs })) : null;
    // Without another filter these are the list's own, which has the latest.
    this.all = new RunSearch(api.queriesFor(filter), this.limited ? undefined : listed);
  }

  async next(api: PipelineApi): Promise<void> {
    const list = api.listRuns.bind(api);
    await Promise.all([this.refs?.next(list), this.nextCommits(api), this.started || this.limited ? this.all.next(list) : undefined]);
    this.started = true;
  }

  private async nextCommits(api: PipelineApi): Promise<void> {
    const commits = this.sources.commits.slice(this.asked, this.asked + COMMITS_PER_PAGE);
    if (commits.length === 0) return;
    const runs = await api.runsOfCommits(commits.map(commit => commit.hash));
    this.asked += commits.length;
    const subjects = new Map(commits.map(commit => [commit.hash, commit.subject]));
    // The answer has no titles.
    for (const run of runs) this.found.set(run.id, { ...run, title: run.title || (subjects.get(run.hash) ?? '') });
  }

  get page(): RunPage {
    const pages = [this.refs?.page, this.all.page].filter(page => page !== undefined);
    // Those of the lists come last: they say more than a commit's.
    const runs = new Map([...this.found, ...pages.flatMap(page => page.runs).map(run => [run.id, run] as const)]);
    return { runs: [...runs.values()].sort(latestFirst), hasMore: this.asked < this.sources.commits.length || pages.some(page => page.hasMore) };
  }
}
