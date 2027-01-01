import { withoutExpressions } from '../../../src/pipelines/name-pattern';
import type { JobGraph, JobNode, PipelineJob } from '../../../src/pipelines/types';
import { shownState, type ShownState } from './pipeline-format';

// Where the jobs of a run go in its diagram: columns of cards, and which card
// has a line to which. GitHub's by what they wait for, GitLab's by stage.

/** A job on a card. */
export interface CardJob {
  /** Stays when it runs again. */
  key: string;
  /** Without what the card's title says. */
  name: string;
  /** Null for one the forge doesn't list. */
  job: PipelineJob | null;
  state: ShownState;
  skipped: boolean;
}

export interface Card {
  id: string;
  kind: 'job' | 'matrix' | 'group' | 'stage';
  /** Null for jobs that have only their place in common. */
  title: string | null;
  jobs: CardJob[];
  state: ShownState;
  /** All of its jobs were. */
  skipped: boolean;
  /** None of its jobs has started. */
  later: boolean;
  /** Of the jobs that run by themselves. */
  count: { passed: number; total: number };
  /** Ids of the cards it waits for, also those without a line. */
  needs: string[];
}

export interface Diagram {
  columns: Card[][];
  edges: { from: string; to: string }[];
}

/** What a card of several jobs shows first. */
const ATTENTION: readonly ShownState[] = ['failed', 'running', 'approval', 'pending', 'later', 'warning', 'canceled', 'passed', 'manual'];
const WAITING: ReadonlySet<ShownState> = new Set(['pending', 'later', 'manual', 'approval']);

/** One state for several jobs. */
export function stateOf(jobs: readonly CardJob[]): Pick<Card, 'state' | 'skipped' | 'later' | 'count'> {
  const ran = jobs.filter(job => !job.skipped);
  const states = new Set(ran.map(({ state }) => state));
  return {
    state: ATTENTION.find(state => states.has(state)) ?? 'canceled',
    skipped: ran.length === 0,
    later: ran.length > 0 && ran.every(job => WAITING.has(job.state)),
    count: { passed: ran.filter(job => job.state === 'passed').length, total: ran.filter(job => job.state !== 'manual').length },
  };
}

/** `check` of `check / fmt`. */
const callerOf = (name: string) => (name.includes(' / ') ? name.split(' / ')[0] : null);

/** The part of a job's name that its card's title doesn't say. */
function nameWithin(title: string | null, name: string): string {
  const shown = withoutExpressions(name) || name;
  if (!title) return shown;
  const caller = callerOf(title);
  if (!shown.startsWith(title)) return caller && shown.startsWith(`${caller} / `) ? shown.slice(caller.length + 3) : shown;
  const rest = shown.slice(title.length).replace(/^[\s:/|,-]+/, '');
  return (/^\(.*\)$/.test(rest) ? rest.slice(1, -1) : rest) || shown;
}

function listed(job: PipelineJob, title: string | null): CardJob {
  return { key: job.name, name: nameWithin(title, job.name), job, state: shownState(job), skipped: job.skipped === true };
}

function cardFor(fields: Pick<Card, 'id' | 'kind' | 'title' | 'needs'>, jobs: readonly CardJob[]): Card {
  const keys = new Map<string, number>();
  const unique = jobs.map(job => {
    const before = keys.get(job.key) ?? 0;
    keys.set(job.key, before + 1);
    return before === 0 ? job : { ...job, key: `${job.key}#${before}` };
  });
  const failed = unique.filter(job => job.state === 'failed');
  return { ...fields, jobs: [...failed, ...unique.filter(job => job.state !== 'failed')], ...stateOf(unique) };
}

/** What each job waits for without what another one of those waits for too, and
 *  how many jobs are one after another before it. */
function reduce(nodes: readonly JobNode[]): { needs: Map<string, string[]>; depth: Map<string, number> } {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const before = new Map<string, Set<string>>();
  const allBefore = (id: string): Set<string> => {
    const known = before.get(id);
    if (known) return known;
    const all = new Set<string>();
    before.set(id, all);
    for (const need of byId.get(id)!.needs) {
      all.add(need);
      for (const other of allBefore(need)) all.add(other);
    }
    return all;
  };
  const needs = new Map(nodes.map(({ id, needs }) => [id, needs.filter(need => !needs.some(other => other !== need && allBefore(other).has(need)))]));
  const depth = new Map<string, number>();
  const depthOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    const found = Math.max(-1, ...needs.get(id)!.map(depthOf)) + 1;
    depth.set(id, found);
    return found;
  };
  nodes.forEach(node => depthOf(node.id));
  return { needs, depth };
}

function byNeeds({ nodes }: JobGraph, jobs: readonly PipelineJob[]): Diagram {
  const byId = new Map(jobs.map(job => [job.id, job]));
  const { needs, depth } = reduce(nodes);
  const leadsTo = new Map<string, string[]>(nodes.map(node => [node.id, []]));
  for (const [id, ids] of needs) for (const need of ids) leadsTo.get(need)!.push(id);

  // Jobs in the same place are one card, if nothing but the place or their
  // caller's name is between them. What a skipped call stands for is apart,
  // as on GitHub.
  const groups = new Map<string, JobNode[]>();
  for (const node of nodes) {
    const key = JSON.stringify(node.jobIds.length > 1 || (node.skippedCall && !node.unlisted) ? [node.id] : [depth.get(node.id), [...needs.get(node.id)!].sort(), [...leadsTo.get(node.id)!].sort(), callerOf(node.title), node.skippedCall === true]);
    const group = groups.get(key);
    if (group) group.push(node);
    else groups.set(key, [node]);
  }

  const cardOfNode = new Map<string, string>();
  for (const group of groups.values()) for (const node of group) cardOfNode.set(node.id, group[0].id);
  const columns: Card[][] = [];
  for (const group of groups.values()) {
    const [first] = group;
    const several = group.length > 1 || first.jobIds.length > 1;
    const title = several && group.length > 1 ? callerOf(first.title) : first.title;
    const cardJobs = group.flatMap(({ id, title: name, jobIds, unlisted }): CardJob[] => (unlisted
      ? [{ key: id, name: several ? nameWithin(title, name) : name, job: null, state: unlisted.skipped ? 'canceled' : 'later', skipped: unlisted.skipped }]
      : jobIds.flatMap(jobId => byId.get(jobId) ?? []).sort((a, b) => byName(a.name, b.name)).map(job => listed(job, several ? title : null))));
    const card = cardFor({
      id: first.id, kind: !several ? 'job' : first.matrix ? 'matrix' : 'group', title,
      needs: [...new Set(group.flatMap(node => node.needs.map(need => cardOfNode.get(need)!)))],
    }, cardJobs);
    (columns[depth.get(first.id)!] ??= []).push(card);
  }
  const lines = new Map<string, Diagram['edges'][number]>();
  for (const [id, ids] of needs) {
    for (const need of ids) {
      const edge = { from: cardOfNode.get(need)!, to: cardOfNode.get(id)! };
      lines.set(JSON.stringify(edge), edge);
    }
  }
  return ordered(columns, [...lines.values()]);
}

const SIZES: Readonly<Record<Card['kind'], number>> = { job: 0, matrix: 1, group: 2, stage: 2 };

/** Each card beside those it needs; then what leads somewhere, then the small
 *  ones, as a long card on top pushes the rest down. */
function ordered(columns: readonly Card[][], edges: Diagram['edges']): Diagram {
  const needs = new Map<string, string[]>();
  const outs = new Map<string, number>();
  for (const { from, to } of edges) {
    needs.set(to, [...(needs.get(to) ?? []), from]);
    outs.set(from, (outs.get(from) ?? 0) + 1);
  }
  let before = new Map<string, number>();
  return {
    edges,
    columns: columns.map(cards => {
      const place = new Map(cards.map(({ id }) => {
        const places = (needs.get(id) ?? []).flatMap(need => before.get(need) ?? []);
        return [id, places.length > 0 ? places.reduce((sum, at) => sum + at, 0) / places.length : 0];
      }));
      const sorted = [...cards].sort((a, b) => place.get(a.id)! - place.get(b.id)! || (outs.get(b.id) ?? 0) - (outs.get(a.id) ?? 0) || SIZES[a.kind] - SIZES[b.kind]);
      before = new Map(sorted.map(({ id }, i) => [id, i]));
      return sorted;
    }),
  };
}

/** As GitLab sorts the jobs of a stage: `test 2` before `test 10`, and capitals
 *  before small letters. The jobs of a matrix too: GitHub's API has them as
 *  they started. */
function byName(a: string, b: string): number {
  const [own, other] = [a, b].map(name => name.split(/(\d+)/));
  for (let i = 0; i < Math.min(own.length, other.length); i++) {
    // Every other part is a number.
    const order = i % 2 ? Number(own[i]) - Number(other[i]) : 0;
    if (order !== 0) return order;
    if (own[i] !== other[i]) return own[i] < other[i] ? -1 : 1;
  }
  return own.length - other.length;
}

function byStage(jobs: readonly PipelineJob[]): Diagram {
  const stages = [...new Set(jobs.map(job => job.stage ?? ''))];
  const columns = stages.map((stage, i) => [cardFor({ id: stage, kind: 'stage', title: stage, needs: stages.slice(Math.max(0, i - 1), i) }, jobs.filter(job => (job.stage ?? '') === stage).sort((a, b) => byName(a.name, b.name)).map(job => listed(job, null)))]);
  return { columns, edges: stages.slice(1).map((to, i) => ({ from: stages[i], to })) };
}

/** `test` of `test (a, b)`. */
const matrixOf = (name: string) => /^(.+?) \(.*\)$/.exec(name)?.[1] ?? null;

/** Which ran after which is all that is known: no lines. */
function byTime(jobs: readonly PipelineJob[]): Diagram {
  const inTurn: PipelineJob[][] = [[]];
  if (jobs.every(job => job.queuedAt)) {
    let end = 0;
    for (const job of [...jobs].sort((a, b) => Date.parse(a.queuedAt!) - Date.parse(b.queuedAt!))) {
      // All before it have ended: it may have waited for them.
      if (end > 0 && Date.parse(job.queuedAt!) >= end) inTurn.push([]);
      inTurn.at(-1)!.push(job);
      if (!job.skipped) end = Math.max(end, job.finishedAt ? Date.parse(job.finishedAt) : Infinity);
    }
  } else {
    inTurn[0].push(...jobs);
  }
  return {
    edges: [],
    columns: inTurn.filter(column => column.length > 0).map((column, i) => {
      const values = new Map<string, number>();
      for (const { name } of column) { const base = matrixOf(name); if (base) values.set(base, (values.get(base) ?? 0) + 1); }
      const groups = new Map<string | null, PipelineJob[]>();
      for (const job of column) {
        const base = matrixOf(job.name);
        const title = callerOf(job.name) ?? (base && values.get(base)! > 1 ? base : null);
        groups.set(title, [...(groups.get(title) ?? []), job]);
      }
      return [...groups].map(([title, own]) => cardFor({
        id: JSON.stringify([i, title]), kind: own.length === 1 ? 'job' : title !== null && values.has(title) ? 'matrix' : 'group', title: own.length === 1 ? own[0].name : title, needs: [],
      }, own.map(job => listed(job, own.length === 1 ? null : title)))).sort((a, b) => SIZES[a.kind] - SIZES[b.kind]);
    }),
  };
}

export function layoutJobs(jobs: readonly PipelineJob[], graph: JobGraph | null): Diagram {
  if (graph) return byNeeds(graph, jobs);
  return jobs.some(job => job.stage !== null) ? byStage(jobs) : byTime(jobs);
}

/** The card and the place on it of a job, which has a new id once it ran again. */
export function findJob({ columns }: Diagram, job: { id: string; name: string }): { card: Card; job: CardJob } | null {
  const all = columns.flat().flatMap(card => card.jobs.map(own => ({ card, job: own })));
  return all.find(({ job: { job: own } }) => own?.id === job.id) ?? all.find(({ job: { job: own } }) => own?.name === job.name) ?? null;
}

/** Several jobs made from one: `rspec 1/3`, `build: [linux]`. */
export interface ParallelJobs { key: string; name: string; jobs: CardJob[] }

export function parallelRows(jobs: readonly CardJob[]): (CardJob | ParallelJobs)[] {
  const baseOf = ({ name }: CardJob) => /^(.+?)(?:: \[.*\]| \d+\/\d+)$/.exec(name)?.[1] ?? null;
  const groups = new Map<string, CardJob[]>();
  for (const job of jobs) { const base = baseOf(job); if (base) groups.set(base, [...(groups.get(base) ?? []), job]); }
  const rows: (CardJob | ParallelJobs)[] = [];
  for (const job of jobs) {
    const base = baseOf(job);
    const group = base && groups.get(base);
    if (!group || group.length === 1) rows.push(job);
    else if (group[0] === job) rows.push({ key: `${base}#all`, name: base!, jobs: group.map(one => ({ ...one, name: one.name.slice(base!.length).replace(/^[\s:]+/, '') })) });
  }
  return rows;
}

/** What a card is called; one without a name of its own by its jobs. */
export const cardName = (card: Card): string => card.title ?? card.jobs.map(({ name }) => name).join(', ');

/** None of it needs a look. */
const allWell = (card: Card) => card.jobs.every(job => job.state === 'passed' || job.skipped);

/** A matrix that passed is one thing. */
export const startsFolded = (card: Card): boolean => card.kind === 'matrix' && allWell(card);
