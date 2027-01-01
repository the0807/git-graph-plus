import { describe, expect, it } from 'vitest';
import { parseWorkflow, workflowSource, type SourceRun } from '../workflow-file';

const CI = '.github/workflows/ci.yml';
const own = { full_name: 'o/r' };
const run = (change: Partial<SourceRun>): SourceRun => ({ event: 'push', path: CI, head_sha: 'h1', repository: own, head_repository: own, ...change });
const called = (name: string, sha: string, ref?: string, repo = 'o/r') => ({ path: `${repo}/.github/workflows/${name}@${sha}`, sha, ...(ref && { ref }) });

describe('workflowSource', () => {
  it('has the file of the commit a push, a dispatch or a schedule ran on, with those it calls', () => {
    const referenced_workflows = [called('a.yml', 'h1'), called('x.yml', 'h1', undefined, 'o/other'), called('old.yml', 'h0', 'refs/tags/v1')];
    for (const event of ['push', 'workflow_dispatch', 'schedule']) {
      expect(workflowSource(run({ event, referenced_workflows })), event).toEqual({ sha: 'h1', path: CI, called: ['.github/workflows/a.yml'] });
    }
    expect(workflowSource(run({ referenced_workflows: null }))).toEqual({ sha: 'h1', path: CI, called: [] });
  });

  it('has the merge commit a pull request ran on, where the run names it', () => {
    const fork = { event: 'pull_request', head_repository: { full_name: 'ann/r' }, pull_requests: [] };
    const merge = called('a.yml', 'm1', 'refs/pull/12/merge');
    expect(workflowSource(run({ ...fork, referenced_workflows: [merge, called('b.yml', 't1', 'refs/tags/v1')] }))).toEqual({ sha: 'm1', path: CI, called: ['.github/workflows/a.yml'] });
    expect(workflowSource(run({ ...fork, referenced_workflows: [merge, called('b.yml', 'm2', 'refs/pull/12/merge')] }))).toBeNull();
    // Which base it has isn't told.
    expect(workflowSource(run({ ...fork, head_branch: 'fix' }))).toEqual({ sha: 'h1', path: CI, called: [], sameAtBaseOf: 'fix' });
    expect(workflowSource(run(fork))).toBeNull();
  });

  it('otherwise takes a pull request\'s own file only if the base has the same', () => {
    const request = { event: 'pull_request', pull_requests: [{ base: { sha: 'b1' } }] };
    expect(workflowSource(run(request))).toEqual({ sha: 'h1', path: CI, called: [], sameAt: 'b1' });
    expect(workflowSource(run({ ...request, head_repository: null }))).toBeNull();
    expect(workflowSource(run({ ...request, pull_requests: [] }))).toBeNull();
  });

  it('has none where it is not certain', () => {
    for (const event of ['pull_request_target', 'merge_group', 'dynamic', 'workflow_run']) expect(workflowSource(run({ event })), event).toBeNull();
    for (const path of ['dynamic/pages/pages-build-deployment', '../x.yml', '.github/workflows/../x.yml', `${CI}@refs/heads/main`, '.github/workflows/a.txt', '']) {
      expect(workflowSource(run({ path })), path).toBeNull();
    }
  });
});

describe('parseWorkflow', () => {
  it('reads the jobs, what they need and call, and the matrix values written out', () => {
    const jobs = parseWorkflow(`
on: push
jobs:
  a: { runs-on: x }
  b:
    name: B \${{ matrix.os }}
    needs: a
    strategy:
      matrix:
        os: [linux, 11]
        include: [{ os: mac, extra: true }]
  c: { needs: [a, b], uses: ./.github/workflows/c.yml }
  d: { strategy: { matrix: "\${{ fromJSON('{}') }}" } }
  e: { strategy: { matrix: { os: "\${{ fromJSON('[]') }}", v: [1, { x: 2 }] } } }
`);
    expect(jobs).toEqual({
      a: { needs: [] },
      b: { name: 'B ${{ matrix.os }}', needs: ['a'], matrix: { os: ['linux', '11', 'mac'], extra: ['true'] } },
      c: { needs: ['a', 'b'], uses: './.github/workflows/c.yml' },
      d: { needs: [], matrix: {} },
      e: { needs: [], matrix: { os: null, v: null } },
    });
  });

  it('gives up on a file it can not trust to be read right, and soon', () => {
    const bomb = ['a0: &a0 [x]', ...Array.from({ length: 10 }, (_, i) => `a${i + 1}: &a${i + 1} [${Array(10).fill(`*a${i}`).join(', ')}]`), 'jobs: { a: { needs: [], x: *a10 } }'].join('\n');
    const bad = {
      broken: 'jobs: [a', 'no jobs': 'on: push', 'a list': 'jobs: [a, b]', text: 'hello', empty: '', 'an unknown need': 'jobs: { a: { needs: z } }',
      'a cycle': 'jobs: { a: { needs: b }, b: { needs: a } }', 'itself': 'jobs: { a: { needs: a } }', bomb,
      large: `jobs: { a: {} }\n#${'x'.repeat(1024 * 1024)}`, 'many jobs': `jobs:\n${Array.from({ length: 1001 }, (_, i) => `  j${i}: {}`).join('\n')}`,
      'a job that is none': 'jobs: { a: 1 }', 'keys in keys': '? '.repeat(800), 'many errors': '"'.repeat(250_000),
      'many keys': Array.from({ length: 35_000 }, (_, i) => `k${i}:`).join('\n'), 'a long name': `jobs: { a: { name: "${'${{'.repeat(50_000)}" } }`,
      'a name that is none': 'jobs: { a: { name: [x] } }',
    };
    for (const [what, text] of Object.entries(bad)) {
      const from = performance.now();
      expect(parseWorkflow(text), what).toBeNull();
      // Well under a second, but for a busy computer; read badly, minutes.
      expect(performance.now() - from, what).toBeLessThan(15_000);
    }
  }, 60_000);

  it('tells a job that may fail, but for one that depends on an expression', () => {
    const jobs = parseWorkflow("jobs: { a: { continue-on-error: true }, b: { continue-on-error: false }, c: { continue-on-error: '${{ matrix.next }}' } }")!;
    expect(Object.values(jobs).map(job => job.mayFail)).toEqual([true, undefined, undefined]);
  });

  it('takes any name for a job\'s', () => {
    const jobs = parseWorkflow('jobs: { __proto__: {}, constructor: { needs: __proto__ } }');
    expect(Object.keys(jobs!)).toEqual(['__proto__', 'constructor']);
  });
});
