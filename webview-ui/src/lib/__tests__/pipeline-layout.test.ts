import { describe, expect, it } from 'vitest';
import { buildJobGraph } from '../../../../src/pipelines/job-graph';
import type { JobGraph, JobNode, PipelineJob } from '../../../../src/pipelines/types';
import { jobFixture as job, WORKFLOW_RUNS, workflowRun } from '../../../../src/pipelines/__tests__/workflow-runs';
import { findJob, layoutJobs, parallelRows, startsFolded, type Diagram } from '../pipeline-layout';

const SKIPPED = { state: 'canceled', skipped: true } as const;
const MANUAL = { state: 'pending', onHold: 'manual' } as const;
/** One node for each job: `b < a` waits for a. */
function graph(...texts: string[]): { jobs: PipelineJob[]; graph: JobGraph } {
  const nodes = texts.map((text): JobNode => { const [id, needs] = text.split(' < '); return { id, title: id, jobIds: [id], needs: needs?.split(',') ?? [] }; });
  return { jobs: nodes.map(node => job(node.id)), graph: { nodes } };
}
const draw = (...texts: string[]) => { const { jobs, graph: g } = graph(...texts); return layoutJobs(jobs, g); };
const short = ({ columns }: Diagram) => columns.map(cards => cards.map(card => `${card.title}: ${card.jobs.map(job => job.name).join()}`));
const edges = (diagram: Diagram) => diagram.edges.map(({ from, to }) => `${from}>${to}`);

describe('layoutJobs by needs', () => {
  it('has every job of a real run once, with lines only from left to right', () => {
    for (const name of WORKFLOW_RUNS) {
      const run = workflowRun(name);
      const graph = buildJobGraph(run.workflow, run.jobs, true)!;
      const { columns, edges } = layoutJobs(run.jobs, graph);
      const cards = columns.flat();
      expect(cards.reduce((n, card) => n + card.jobs.length, 0), name).toBe(graph.nodes.reduce((n, { jobIds, unlisted }) => n + (unlisted ? 1 : jobIds.length), 0));
      const column = new Map(columns.flatMap((cards, i) => cards.map(card => [card.id, i])));
      expect(edges.every(({ from, to }) => column.get(from)! < column.get(to)!), name).toBe(true);
      expect(cards.flatMap(card => card.jobs).every(job => job.name !== '' && !job.name.includes('${{')), name).toBe(true);
      for (const card of cards) expect(new Set(card.jobs.map(job => job.key)).size, name).toBe(card.jobs.length);
    }
  });

  it('puts a large run where GitHub does', () => {
    const run = workflowRun('nested-calls');
    const { columns, edges } = layoutJobs(run.jobs, buildJobGraph(run.workflow, run.jobs, true));
    expect(columns.map(cards => cards.length)).toEqual([2, 15, 14, 2, 1, 2, 1, 1]);
    // Skipped: not with the other 20 of its caller.
    expect(columns[1].find(card => card.title?.startsWith('check / crates policies'))?.jobs).toHaveLength(1);
    expect(edges).toHaveLength(49);
  });

  it('draws no line that another need already stands for', () => {
    expect(edges(draw('a', 'b < a', 'c < a,b'))).toEqual(['a>b', 'b>c']);
    expect(layoutJobs(...Object.values(graph('a', 'b < a', 'c < a,b')) as [PipelineJob[], JobGraph]).columns[2][0].needs).toEqual(['a', 'b']);
  });

  it('puts jobs in the same place on one card, by their caller', () => {
    expect(short(draw('lint', 'test', 'check / fmt / rust', 'check / spell', 'z < lint,test'))).toEqual([['null: lint,test', 'check: fmt / rust,spell'], ['z: z']]);
    expect(short(draw('a', 'b', 'z < a'))).toEqual([['a: a', 'b: b'], ['z: z']]);
  });

  it('names the jobs of a matrix by their values', () => {
    const jobs = ['test (node 22)', 'test (node 20)', 'test'].map(name => job(name));
    const node: JobNode = { id: 't', title: 'test', jobIds: jobs.map(job => job.id), needs: [], matrix: true };
    expect(short(layoutJobs(jobs, { nodes: [node] }))).toEqual([['test: test,node 20,node 22']]);
    const skipped = job('on ${{ matrix.os }}', SKIPPED);
    expect(short(layoutJobs([skipped], { nodes: [{ ...node, title: 'on', jobIds: [skipped.id] }] }))).toEqual([['on: on']]);
  });

  it('orders a column by what is before it, then by what comes after', () => {
    expect(short(draw('a', 'b', 'x < b', 'y < a', 'z', 'p < a', 'q < p')).slice(0, 2)).toEqual([['a: a', 'b: b', 'z: z'], ['p: p', 'y: y', 'x: x']]);
  });

  it('has the jobs of a matrix by name, not as they came', () => {
    const jobs = ['test (linux, 10)', 'test (linux, 2)', 'test (linux, 1)'].map(name => job(name));
    const node: JobNode = { id: 't', title: 'test', jobIds: jobs.map(({ id }) => id), needs: [], matrix: true };
    expect(layoutJobs(jobs, { nodes: [node] }).columns[0][0].jobs.map(({ job }) => job!.name)).toEqual(['test (linux, 1)', 'test (linux, 2)', 'test (linux, 10)']);
  });

  it('puts what failed first, and tells how a card stands', () => {
    const card = (...changes: Partial<PipelineJob>[]) => {
      const jobs = changes.map((change, i) => job(`j${i}`, change));
      return layoutJobs(jobs, { nodes: [{ id: 'm', title: 'm', jobIds: jobs.map(job => job.id), needs: [], matrix: true }] }).columns[0][0];
    };
    expect(card({}, { state: 'running' }, { state: 'failed' }, SKIPPED)).toMatchObject({ state: 'failed', count: { passed: 1, total: 3 }, jobs: [{ name: 'j2' }, { name: 'j0' }, { name: 'j1' }, { name: 'j3' }] });
    expect(card({}, { state: 'running' }, { state: 'pending' }).state).toBe('running');
    expect(card({}, {}, {}, MANUAL)).toMatchObject({ state: 'passed', count: { passed: 3, total: 3 }, later: false });
    expect(card(MANUAL, MANUAL)).toMatchObject({ state: 'manual', count: { total: 0 }, later: true });
    expect(card(SKIPPED, SKIPPED)).toMatchObject({ state: 'canceled', skipped: true, later: false });
    expect(card({}, { state: 'failed', allowFailure: true })).toMatchObject({ state: 'warning', count: { passed: 1, total: 2 } });
    expect(card({ state: 'failed' }, { state: 'failed', allowFailure: true }).state).toBe('failed');
    expect(card({}, { state: 'canceled' }).state).toBe('canceled');
  });

  it('shows jobs the forge does not list', () => {
    const { columns } = layoutJobs([job('a')], { nodes: [
      { id: 'a', title: 'a', jobIds: ['a'], needs: [] },
      { id: 'b', title: 'b', jobIds: [], unlisted: { name: 'b', skipped: false }, needs: ['a'] },
      { id: 'c', title: 'c', jobIds: [], unlisted: { name: 'c', skipped: true }, needs: ['b'] },
    ] });
    expect(columns.flat()).toMatchObject([{ later: false }, { later: true, state: 'later', jobs: [{ job: null }] }, { skipped: true, later: false }]);
  });
});

describe('layoutJobs without needs', () => {
  it('has a column for each stage of GitLab, in order', () => {
    const diagram = layoutJobs([job('a', { stage: 'build' }), job('b', { stage: 'test' }), job('c', { stage: 'test' })], null);
    expect(short(diagram)).toEqual([['build: a'], ['test: b,c']]);
    expect(edges(diagram)).toEqual(['build>test']);
    expect(diagram.columns[0][0].kind).toBe('stage');
  });

  it('goes by the times on GitHub, without lines', () => {
    const at = (name: string, queued: number, finished: number | null) => job(name, { queuedAt: `2026-01-01T00:00:${String(queued).padStart(2, '0')}Z`, finishedAt: finished === null ? null : `2026-01-01T00:00:${finished}Z` });
    const diagram = layoutJobs([at('c', 30, 40), at('t (1)', 0, 20), at('t (2)', 0, 30), at('b', 1, 12), at('d', 31, null), at('e', 45, null)], null);
    expect(short(diagram)).toEqual([['b: b', 't: 1,2'], ['null: c,d,e']]);
    expect(diagram.edges).toEqual([]);
    expect(layoutJobs([job('a'), job('b')], null).columns).toHaveLength(1);
    expect(layoutJobs([], null).columns).toEqual([]);
  });
});

it('finds a job by its id, or by its name once it ran again', () => {
  const diagram = draw('a', 'b < a');
  expect(findJob(diagram, { id: 'b', name: 'a' })?.card.id).toBe('b');
  expect(findJob(diagram, { id: '99', name: 'a' })?.card.id).toBe('a');
  expect(findJob(diagram, { id: '99', name: 'z' })).toBeNull();
});

it('leaves a skipped call on a card of its own', () => {
  const jobs = ['a', 'b', 'review', 'notify'].map(name => job(name));
  const nodes = jobs.map(({ id, name }) => ({ id, title: name, jobIds: [id], needs: [], ...(['review', 'notify'].includes(name) && { skippedCall: true as const }) }));
  expect(layoutJobs(jobs, { nodes }).columns[0].map(card => card.jobs.map(({ name }) => name))).toEqual([['review'], ['notify'], ['a', 'b']]);
  // Its jobs, where its workflow is known, stay together but not with the others.
  const known = ['c / a', 'c / b', 'c / x', 'c / y'].map((title, i): JobNode => ({ id: title, title, needs: [], jobIds: i < 2 ? [jobs[i].id] : [], ...(i > 1 && { unlisted: { name: title, skipped: true }, skippedCall: true as const }) }));
  expect(layoutJobs(jobs, { nodes: known }).columns[0].map(card => card.jobs.length)).toEqual([2, 2]);
});

it('has capitals before small letters in a stage, and one that may fail in its place, as GitLab does', () => {
  const names = ['test 10', 'macOS Build', 'No options', 'audit', 'test 2', 'Clang'];
  const { columns } = layoutJobs(names.map((name, i) => ({ id: String(i), name, stage: 'build', state: name === 'macOS Build' ? 'failed' : 'passed', allowFailure: true, queuedAt: null, startedAt: null, finishedAt: null, url: '', steps: [] })), null);
  expect(columns[0][0].jobs.map(job => job.name)).toEqual(['Clang', 'No options', 'audit', 'macOS Build', 'test 2', 'test 10']);
});

it('has the jobs of a stage by name, as GitLab does, but the failed ones first', () => {
  const jobs = ['docs', 'check 10', 'lint:all', 'check 2', 'lint', 'unit'].map(name => job(name, { stage: 't', ...(name === 'unit' && { state: 'failed' }) }));
  expect(layoutJobs(jobs, null).columns[0][0].jobs.map(({ name }) => name)).toEqual(['unit', 'check 2', 'check 10', 'docs', 'lint', 'lint:all']);
});

it('puts the parallel jobs of a stage in one row', () => {
  const { columns: [[card]] } = layoutJobs(['rspec 1/3', 'lint', 'rspec 2/3', 'build: [a, b]', 'build: [c]', 'one: [x]'].map(name => job(name, { stage: 't' })), null);
  expect(parallelRows(card.jobs).map(row => ('jobs' in row ? `${row.name}(${row.jobs.map(job => job.name)})` : row.name))).toEqual(['build([a, b],[c])', 'lint', 'one: [x]', 'rspec(1/3,2/3)']);
});

it('starts with a matrix that passed folded', () => {
  const cardOf = (count: number, matrix: boolean, change: Partial<PipelineJob> = {}) => {
    const jobs = Array.from({ length: count }, (_, i) => job(`j${i}`, i === 0 ? change : {}));
    return layoutJobs(jobs, { nodes: matrix ? [{ id: 'm', title: 'm', jobIds: jobs.map(job => job.id), needs: [], matrix: true }] : jobs.map(({ id }) => ({ id, title: id, jobIds: [id], needs: [] })) }).columns[0][0];
  };
  expect([cardOf(2, true), cardOf(2, true, { state: 'failed' }), cardOf(8, false), cardOf(3, true, SKIPPED)].map(startsFolded)).toEqual([true, false, false, true]);
});

it('lays out 1,000 jobs soon', () => {
  const nodes = Array.from({ length: 1000 }, (_, i): JobNode => ({ id: `j${i}`, title: `j${i}`, jobIds: [`j${i}`], needs: i < 50 ? [] : [`j${i - 50}`, `j${Math.max(0, i - 51)}`] }));
  const jobs = nodes.map(node => job(node.id));
  layoutJobs(jobs, { nodes });
  const from = performance.now();
  layoutJobs(jobs, { nodes });
  expect(performance.now() - from).toBeLessThan(250);
});
