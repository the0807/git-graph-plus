import { describe, expect, it } from 'vitest';
import { buildJobGraph } from '../job-graph';
import type { JobGraph, PipelineJob } from '../types';
import { parseWorkflow, type Workflow } from '../workflow-file';
import { jobFixture as job, WORKFLOW_RUNS, workflowRun } from './workflow-runs';

const A = '.github/workflows/a.yml';
const B = '.github/workflows/b.yml';
const workflow = (jobs: string, called: Record<string, string> = {}): Workflow => ({
  jobs: parseWorkflow(`jobs: { ${jobs} }`)!, called: Object.fromEntries(Object.entries(called).map(([path, text]) => [path, parseWorkflow(`jobs: { ${text} }`)!])),
});
const SKIPPED = { state: 'canceled', skipped: true } as const;
/** `id: jobs < needs`, with `-` for a skipped job that isn't listed and `+` for one to come. */
const short = (graph: JobGraph | null) => graph?.nodes.map(({ id, jobIds, unlisted, needs }) =>
  `${id}: ${unlisted ? `${unlisted.skipped ? '-' : '+'}${unlisted.name}` : jobIds.join()}${needs.length ? ` < ${needs.join()}` : ''}`) ?? null;
const jobs = (...names: string[]) => names.map(name => job(name));

describe('buildJobGraph', () => {
  it('finds each job of a real run in its file', () => {
    for (const name of WORKFLOW_RUNS) {
      const run = workflowRun(name);
      const graph = buildJobGraph(run.workflow, run.jobs, true);
      expect(graph, name).not.toBeNull();
      const placed = graph!.nodes.flatMap(node => node.jobIds);
      expect(new Set(placed).size, name).toBe(placed.length);
      const names = new Set(graph!.nodes.flatMap(node => node.unlisted ? [node.unlisted.name.split(' / ')[0]] : []));
      // A skipped caller is there as what it would have called.
      const gone = run.jobs.filter(job => !placed.includes(job.id));
      expect(gone.filter(job => !job.skipped || !names.has(job.name.split(' / ')[0])).map(job => job.name), name).toEqual([]);
      const ids = new Set(graph!.nodes.map(node => node.id));
      expect(graph!.nodes.flatMap(node => node.needs).filter(id => !ids.has(id)), name).toEqual([]);
    }
    const { workflow: nested, jobs: listed } = workflowRun('nested-calls');
    const graph = buildJobGraph(nested, listed, true)!;
    expect(graph.nodes.reduce((n, { jobIds, unlisted }) => n + (unlisted ? 1 : jobIds.length), 0)).toBe(171);
  });

  it('tells which stand for a call that was skipped', () => {
    const graph = buildJobGraph(workflow(`a: {}, b: { uses: o/other/${A}@v1 }, c: { uses: o/other/${A}@v1 }, d: { uses: ./${B} }, e: { uses: ./${B} }`, { [B]: 'x: {}' }), [job('a', SKIPPED), job('b', SKIPPED), job('c / q'), job('d', SKIPPED), job('e / x')], true);
    expect(graph?.nodes.filter(node => node.skippedCall).map(node => node.title)).toEqual(['b', 'd / x']);
  });

  it('gives a job to the name that fits it best, and says nothing if two do', () => {
    const of = (text: string, ...names: string[]) => short(buildJobGraph(workflow(text), jobs(...names), true));
    expect(of('a: { name: "${{ x }}" }, b: { name: test }', 'test', 'other')).toEqual(['a: other', 'b: test']);
    expect(of('a: { name: "t ${{ x }}" }, b: { name: "t on ${{ x }}" }', 't on a', 't a')).toEqual(['a: t a', 'b: t on a']);
    expect(of('a: { name: "${{ x }} t" }, b: { name: "t ${{ x }}" }', 't x t')).toBeNull();
    expect(of('a: {}', 'a', 'b')).toBeNull();
    // One without a matrix runs once: the other is of a job whose name isn't known.
    expect(of('lint: {}, all: { needs: lint, name: "${{ matrix.s }}", strategy: { matrix: { s: "${{ fromJSON(x) }}" } } }', 'lint', 'lint', 'unit')).toBeNull();
  });

  it('says nothing when a job was there before one it needs had ended', () => {
    const at = (ms: number) => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
    const text = workflow('a: {}, b: { needs: a }');
    const pair = (queued: number, change: Partial<PipelineJob> = {}) => [job('a', { finishedAt: at(10_000) }), job('b', { queuedAt: at(queued), ...change })];
    expect(buildJobGraph(text, pair(7_999), true)).toBeNull();
    expect(buildJobGraph(text, pair(8_000), true)).not.toBeNull();
    expect(buildJobGraph(text, pair(0, SKIPPED), true)).not.toBeNull();
  });

  it('puts the jobs of a called workflow in the place of its caller', () => {
    const text = workflow(`a: {}, c: { needs: a, uses: ./${A} }, z: { needs: c }`, {
      [A]: `x: { name: X }, y: { needs: x, uses: ./${B} }, w: { needs: x }`, [B]: 'deep: {}',
    });
    expect(short(buildJobGraph(text, jobs('a', 'c / X', 'c / y / deep', 'c / w', 'z'), true))).toEqual([
      'a: a', 'c / x: c / X < a', 'c / y / deep: c / y / deep < c / x', 'c / w: c / w < c / x', 'z: z < c / y / deep,c / w',
    ]);
  });

  it('knows both ways to call a workflow of the same repository', () => {
    const text = workflow(`c: { uses: $/${A} }`, { [A]: 'x: {}, y: { needs: x }' });
    expect(short(buildJobGraph(text, jobs('c / x', 'c / y'), true))).toEqual(['c / x: c / x', 'c / y: c / y < c / x']);
  });

  it('keeps a caller whose jobs it can not tell apart as one', () => {
    const called = { [A]: 'x: {}' };
    const of = (caller: string, ...names: string[]) => short(buildJobGraph(workflow(`c: { ${caller} }, z: { needs: c }`, called), jobs(...names, 'z'), true));
    expect(of(`uses: ./${A}, strategy: { matrix: { n: [1, 2] } }`, 'c (1) / x', 'c (2) / x')).toEqual(['c: c (1) / x,c (2) / x', 'z: z < c']);
    expect(of(`uses: o/other/${A}@v1`, 'c / q')).toEqual(['c: c / q', 'z: z < c']);
    expect(of(`uses: ./${B}`, 'c / q', 'c / r')).toEqual(['c: c / q,c / r', 'z: z < c']);
    expect(of(`uses: ./${A}, name: "\${{ n }}"`, 'run / x')).toEqual(['c: run / x', 'z: z < c']);
    // It runs, and its jobs aren't there yet.
    expect(of(`uses: ./${A}`, 'c')).toEqual(['c: c', 'z: z < c']);
  });

  it('does not follow workflows that call each other, or too many', () => {
    expect(short(buildJobGraph(workflow(`c: { uses: ./${A} }`, { [A]: `d: { uses: ./${A} }` }), jobs('c / d / e'), true))).toEqual(['c / d: c / d / e']);
    const wide = (path: string) => Array.from({ length: 200 }, (_, i) => `j${i}: { uses: ./${path} }`).join();
    expect(buildJobGraph(workflow(wide(A), { [A]: wide(B), [B]: 'x: {}' }), jobs('j0 / j0 / x'), true)).toBeNull();
  });

  it('has what a skipped caller would have called', () => {
    const text = workflow(`c: { uses: ./${A} }, z: { needs: c }`, { [A]: 'x: { name: "on ${{ matrix.os }}" }, y: { needs: x, name: "why (${{ matrix.os }})" }' });
    expect(short(buildJobGraph(text, [job('c', SKIPPED), job('z', SKIPPED)], true))).toEqual(['c / x: -c / x', 'c / y: -c / why < c / x', 'z: z < c / y']);
  });

  it('has what is still to come, until the run is over', () => {
    const text = workflow('a: {}, b: { needs: a }, c: { needs: b }');
    expect(short(buildJobGraph(text, jobs('a'), false))).toEqual(['a: a', 'b: +b < a', 'c: +c < b']);
    expect(short(buildJobGraph(text, jobs('a', 'c'), true))).toEqual(['a: a', 'c: c < a']);
  });
});
