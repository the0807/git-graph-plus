import { describe, expect, it, vi } from 'vitest';
import { readWorkflow } from '../github-workflow';
import { ForgeError } from '../http';
import { projectFor } from '../project';
import type { ApiRequest } from '../types';
import type { Workflow } from '../workflow-file';

const project = projectFor('git@github.com:o/r.git')!;
const CI = '.github/workflows/ci.yml';
const A = '.github/workflows/a.yml';
const RUN = { event: 'push', path: CI, head_sha: 'h1', repository: { full_name: 'o/r' }, head_repository: { full_name: 'o/r' }, referenced_workflows: [{ path: `o/r/${A}@h1`, sha: 'h1' }] };
const text = `jobs: { c: { uses: ./${A} } }`;
const blobs = (...texts: (string | null)[]) => ({ data: { repository: Object.fromEntries(texts.map((text, i) => [`f${i}`, text === null ? null : { text, isTruncated: false }])) } });

function read(run: object, files: (r: ApiRequest) => unknown) {
  const send = vi.fn(async (r: ApiRequest) => JSON.stringify(r.path === '/repos/o/r/actions/runs/7' ? run : files(r)));
  return { send, answer: readWorkflow(project, send, '7') as Promise<Workflow | null> };
}

describe('readWorkflow', () => {
  it('reads the file and all it calls with one more request', async () => {
    const { send, answer } = read(RUN, () => blobs(text, 'jobs: { x: {} }'));
    expect(await answer).toEqual({ jobs: { c: { needs: [], uses: `./${A}` } }, called: { [A]: { x: { needs: [] } } } });
    expect(send).toHaveBeenCalledTimes(2);
    const { path, body } = send.mock.calls[1][0];
    expect(path).toBe('/graphql');
    expect(body!.query).toContain(`f0: object(expression: ${JSON.stringify(`h1:${CI}`)})`);
    expect(body!.query).toContain(`f1: object(expression: ${JSON.stringify(`h1:${A}`)})`);
    expect(body!.query).toContain('repository(owner: "o", name: "r")');
  });

  it('asks for nothing more where the file is not certain', async () => {
    const { send, answer } = read({ ...RUN, event: 'pull_request_target' }, () => { throw new Error('asked'); });
    expect(await answer).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('needs the base of a pull request to have the same file', async () => {
    const request = { ...RUN, event: 'pull_request', referenced_workflows: [], pull_requests: [{ base: { sha: 'b1' } }] };
    const same = read(request, () => blobs(text, text));
    expect(await same.answer).toEqual({ jobs: { c: { needs: [], uses: `./${A}` } }, called: {} });
    expect(same.send.mock.calls[1][0].body!.query).toContain(`"b1:${CI}"`);
    expect(await read(request, () => blobs(text, 'jobs: { z: {} }')).answer).toBeNull();
    expect(await read(request, () => blobs(text, null)).answer).toBeNull();
  });

  it('finds the base of a pull request from a fork in the same request', async () => {
    const fork = { ...RUN, event: 'pull_request', head_branch: 'fix "1"', head_repository: { full_name: 'ann/r' }, referenced_workflows: [], pull_requests: [] };
    const base = (text: string | null) => (text === null ? null : { target: { file: { object: { text, isTruncated: false } } } });
    const found = (...nodes: object[]) => () => ({ data: { repository: { ...blobs(text).data.repository, requests: { nodes } } } });
    const same = read(fork, found({ headRefOid: 'h0', baseRef: base('jobs: { z: {} }') }, { headRefOid: 'h1', baseRef: base(text) }));
    expect((await same.answer)?.jobs).toEqual({ c: { needs: [], uses: `./${A}` } });
    expect(same.send).toHaveBeenCalledTimes(2);
    expect(same.send.mock.calls[1][0].body!.query).toContain('pullRequests(headRefName: "fix \\"1\\""');
    // Another file there, a base that is gone, no such request, and two with different bases.
    for (const nodes of [[base('jobs: { z: {} }')], [base(null)], [], [base(text), base('jobs: { z: {} }')]]) {
      expect(await read(fork, found(...nodes.map(baseRef => ({ headRefOid: 'h1', baseRef })))).answer).toBeNull();
    }
    // Without GraphQL it can't be told.
    const without = read(fork, r => { if (r.path === '/graphql') throw new ForgeError('unauthorized', 'x'); return { content: '' }; });
    expect(await without.answer as unknown).toBe('needs-login');
    expect(without.send).toHaveBeenCalledTimes(2);
  });

  it('has none without the file, and leaves out what it can not read of the others', async () => {
    expect(await read(RUN, () => blobs(null, 'jobs: { x: {} }')).answer).toBeNull();
    expect(await read(RUN, () => ({ data: { repository: { f0: { text, isTruncated: true } } } })).answer).toBeNull();
    expect((await read(RUN, () => blobs(text, 'not yaml: [')).answer)?.called).toEqual({});
  });

  it('reads just the file where the login can not use GraphQL', async () => {
    for (const kind of ['unauthorized', 'forbidden'] as const) {
      const { send, answer } = read(RUN, r => {
        if (r.path === '/graphql') throw new ForgeError(kind, 'x');
        return { encoding: 'base64', content: Buffer.from(text).toString('base64') };
      });
      expect((await answer)?.called).toEqual({});
      expect(send.mock.calls.at(-1)![0]).toEqual({ method: 'GET', path: `/repos/o/r/contents/${CI}?ref=h1` });
    }
    await expect(read(RUN, () => { throw new ForgeError('offline', 'x'); }).answer).rejects.toThrow();
    // A limit, too, is answered with 200.
    await expect(read(RUN, () => ({ data: null, errors: [{ type: 'RATE_LIMITED' }] })).answer).rejects.toMatchObject({ kind: 'failed' });
  });

  it('reads no more than 512 KB in all', async () => {
    const referenced_workflows = [0, 1, 2].map(i => ({ path: `o/r/.github/workflows/w${i}.yml@h1`, sha: 'h1' }));
    const large = `jobs: { x: {} }\n#${'x'.repeat(200_000)}`;
    expect(Object.keys((await read({ ...RUN, referenced_workflows }, () => blobs(text, large, large, large)).answer)!.called)).toHaveLength(2);
  });

  it('follows no more than 50 files, and only takes an id', async () => {
    const referenced_workflows = Array.from({ length: 60 }, (_, i) => ({ path: `o/r/.github/workflows/w${i}.yml@h1`, sha: 'h1' }));
    const { send, answer } = read({ ...RUN, referenced_workflows }, () => blobs(text));
    await answer;
    expect(send.mock.calls[1][0].body!.query.match(/object\(/g)).toHaveLength(51);
    await expect(readWorkflow(project, send, '../7')).rejects.toThrow();
  });
});
