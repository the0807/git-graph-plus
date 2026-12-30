import { describe, expect, it, vi } from 'vitest';
import { projectFor } from '../project';
import { requestApi } from '../pull-requests';
import type { ApiRequest } from '../types';

function api(url: string, answer: (r: ApiRequest) => unknown, signedIn = true) {
  const send = vi.fn(async (r: ApiRequest) => JSON.stringify(answer(r)));
  return { send, api: requestApi(projectFor(url)!, send, signedIn), query: (call = 0) => send.mock.calls[call][0].body!.query };
}

const github = (change: Record<string, unknown> = {}) => ({
  number: 12, title: 'Pay', url: 'https://github.com/o/r/pull/12', state: 'OPEN', isDraft: false, headRefName: 'pay', headRefOid: 'abc', baseRefName: 'main',
  headRepository: { nameWithOwner: 'o/r' }, updatedAt: 'u', mergeable: 'MERGEABLE', ...change,
});
const PAY = { number: '#12', title: 'Pay', url: 'https://github.com/o/r/pull/12', state: 'open', notes: [], hash: 'abc', repo: 'o/r', branch: 'pay', base: 'main', updatedAt: 'u' };

describe('on GitHub', () => {
  it('lists the open ones, drafts and those of a deleted fork among them', async () => {
    const { api: gh, query } = api('git@github.com:o/r.git', () => ({ data: { repository: { nameWithOwner: 'o/r', pullRequests: {
      nodes: [github(), github({ isDraft: true, mergeable: 'CONFLICTING' }), github({ headRepository: null })], pageInfo: { hasNextPage: true },
    } } } }));
    expect(await gh.listOpen()).toEqual({ path: 'o/r', complete: false, requests: [PAY, { ...PAY, state: 'draft', notes: ['conflicts'] }, { ...PAY, repo: '' }] });
    expect(query()).toContain('repository(owner: "o", name: "r")');
  });

  it('finds them by branch, no more at once than it answers soon', async () => {
    const { send, api: gh, query } = api('git@github.com:o/r.git', () => ({ data: { repository: { b0: { nodes: [github({ state: 'MERGED', mergeable: 'CONFLICTING' })] }, b1: { nodes: [github({ state: 'CLOSED', isDraft: true })] } } } }));
    const names = ['a"b', ...Array.from({ length: 40 }, (_, i) => `b${i}`)];
    expect((await gh.ofBranches!(names)).slice(0, 2)).toEqual([{ ...PAY, state: 'merged' }, { ...PAY, state: 'closed' }]);
    expect(send).toHaveBeenCalledTimes(2);
    // A name can't end the string it is in.
    expect(query()).toContain('headRefName: "a\\"b"');
  });

  it('reads what reviews say by number', async () => {
    const { api: gh, query } = api('git@github.com:o/r.git', () => ({ data: { repository: { r0: { reviewDecision: 'APPROVED' }, r1: { reviewDecision: 'CHANGES_REQUESTED' }, r2: { reviewDecision: 'REVIEW_REQUIRED' }, r3: null } } }));
    expect([...await gh.reviews!(['#1', '#2', '#3', '#4'])]).toEqual([['#1', null], ['#2', 'changes-requested'], ['#3', null], ['#4', null]]);
    expect(query()).toContain('r1: pullRequest(number: 2)');
  });

  it('lists them without a login too, but finds none by branch', async () => {
    const { send, api: gh } = api('git@github.com:o/r.git', () => [
      { number: 12, title: 'Pay', html_url: PAY.url, draft: false, head: { ref: 'pay', sha: 'abc', repo: { full_name: 'o/r' } }, base: { ref: 'main', repo: { full_name: 'o/r' } }, updated_at: 'u' },
    ], false);
    expect(await gh.listOpen()).toEqual({ path: 'o/r', complete: true, requests: [PAY] });
    expect(send.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/repos/o/r/pulls?state=open&sort=updated&direction=desc&per_page=100' });
    expect([gh.ofBranches, gh.reviews]).toEqual([null, null]);
  });

  it('fails when the query did, which GitHub answers with 200', async () => {
    await expect(api('git@github.com:o/r.git', () => ({ data: { repository: null }, errors: [{}] })).api.listOpen()).rejects.toMatchObject({ kind: 'failed' });
  });
});

it('reads merge requests on GitLab', async () => {
  const node = { iid: '5', title: 'Pay', webUrl: 'u5', draft: false, state: 'opened', sourceBranch: 'pay', targetBranch: 'main', diffHeadSha: 'abc', sourceProject: { fullPath: 'a/b/c' }, conflicts: false, reviewers: { nodes: [{ mergeRequestInteraction: null }, { mergeRequestInteraction: { reviewState: 'APPROVED' } }] }, updatedAt: 'u' };
  const requested = { nodes: [...node.reviewers.nodes, { mergeRequestInteraction: { reviewState: 'REQUESTED_CHANGES' } }] };
  const { api: gl, query } = api('git@gitlab.com:a/b/c.git', ({ body }) => ({ data: { project: body!.query.includes('sourceBranches')
    ? { opened: { nodes: [] }, merged: { nodes: [{ ...node, state: 'merged', conflicts: true }] }, closed: { nodes: [{ ...node, state: 'closed', draft: true }] } }
    : { fullPath: 'a/b/c', mergeRequests: { nodes: [node, { ...node, draft: true, conflicts: true, reviewers: requested }], pageInfo: { hasNextPage: false } } } } }));
  const { path, requests, complete } = await gl.listOpen();
  expect([path, complete]).toEqual(['a/b/c', true]);
  expect(requests.map(r => [r.number, r.state, r.notes, r.repo, r.branch])).toEqual([['!5', 'open', [], 'a/b/c', 'pay'], ['!5', 'draft', ['changes-requested', 'conflicts'], 'a/b/c', 'pay']]);
  expect((await gl.ofBranches!(['pay'])).map(r => [r.state, r.notes])).toEqual([['merged', []], ['closed', []]]);
  expect(query(1)).toContain('sourceBranches: ["pay"]');
  expect(gl.reviews).toBeNull();
});
