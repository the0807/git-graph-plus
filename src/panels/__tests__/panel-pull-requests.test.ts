import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const H = vi.hoisted(() => ({ config: {} as Record<string, unknown> }));
vi.mock('vscode', () => ({
  l10n: { t: (id: string) => id },
  workspace: { getConfiguration: () => ({ get: (key: string, fallback: unknown) => H.config[key] ?? fallback }) },
}));

import type { GitService } from '../../git/git-service';
import type { BranchData } from '../../git/types';
import { ForgeError } from '../../pipelines/http';
import type { PlacedRequest } from '../../pipelines/types';
import type { ExtensionMessage } from '../../utils/message-bus';
import { PipelineConnections } from '../pipeline-connections';
import { PanelPullRequests } from '../panel-pull-requests';

const NOW = Date.UTC(2026, 0, 2);
const node = (number: number, branch: string, change: Record<string, unknown> = {}) => ({
  number, title: `t${number}`, url: `https://github.com/o/r/pull/${number}`, state: 'OPEN', isDraft: false, headRefName: branch, headRefOid: `h${number}`, baseRefName: 'main',
  headRepository: { nameWithOwner: 'o/r' }, updatedAt: '1', mergeable: 'MERGEABLE', ...change,
});
const refs = (tip = 'a'): BranchData => ({
  head: { detached: false, hash: tip }, branches: [{ name: 'origin/main', remote: 'origin', current: false, ahead: 0, behind: 0, hash: tip }],
  tags: [], remotes: ['origin', 'fork'].map(name => ({ name, fetchUrl: '', pushUrl: '' })), preferredRemote: null, stashes: [], worktrees: [],
});

let urls: Record<string, string>;
/** By the repository asked. */
let open: Record<string, ReturnType<typeof node>[]>;
let byName: ReturnType<typeof node>[];
let decisions: Record<string, string>;
let failure: ForgeError | null;
let queries: string[];
let posted: ExtensionMessage[];
let visible: boolean;
let requests: PanelPullRequests;

const settle = () => vi.advanceTimersByTimeAsync(0);
const lists = () => queries.filter(q => q.includes('states: OPEN,')).length;
const data = () => posted.flatMap(m => (m.type === 'pullRequestsData' ? [m.payload] : []));
const found = () => posted.flatMap(m => (m.type === 'branchRequests' ? [m.payload.requests] : [])).at(-1);
const brief = (of: readonly PlacedRequest[] | null | undefined) => of?.map(r => [r.remote, r.branch, r.number, r.state, ...r.notes]);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  H.config = {};
  urls = { origin: 'https://github.com/o/r.git', fork: 'https://github.com/Ann/r.git' };
  open = { 'o/r': [node(1, 'pay')] };
  byName = [];
  decisions = {};
  failure = null;
  queries = [];
  posted = [];
  visible = true;
  const connections = new PipelineConnections(async project => ({
    missing: null,
    send: async ({ body }) => {
      const { query } = body!;
      queries.push(query);
      if (failure) throw failure;
      if (query.includes('reviewDecision')) {
        return JSON.stringify({ data: { repository: Object.fromEntries([...query.matchAll(/(r\d+): pullRequest\(number: (\d+)\)/g)].map(([, key, number]) => [key, { reviewDecision: decisions[number] ?? null }])) } });
      }
      if (query.includes('headRefName: ')) return JSON.stringify({ data: { repository: { b0: { nodes: project.path === 'o/r' ? byName : [] } } } });
      return JSON.stringify({ data: { repository: { pullRequests: { nodes: open[project.path] ?? [], pageInfo: { hasNextPage: false } } } } });
    },
  }));
  const git = { getRemoteWebSourceUrl: async (name: string) => urls[name], longLivedBranches: async () => new Set(['main', 'develop']) } as unknown as GitService;
  requests = new PanelPullRequests({ gitService: git, panel: { get visible() { return visible; } }, post: m => { posted.push(m); } }, connections);
});
afterEach(() => {
  requests.dispose();
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

async function show(): Promise<void> {
  requests.onRefs(refs());
  requests.onGraphShown();
  await settle();
}

describe('the open pull requests', () => {
  it('are on the remote that has their branch, whichever repository they go into', async () => {
    open['o/r'] = [node(1, 'pay'), node(2, 'main', { headRepository: { nameWithOwner: 'ann/R' } }), node(3, 'main', { headRepository: { nameWithOwner: 'bob/r' } }), node(4, 'x', { headRepository: null })];
    await show();
    expect(data()[0].searches).toBe(true);
    expect(brief(data()[0].open)).toEqual([['origin', 'pay', '#1', 'open'], ['fork', 'main', '#2', 'open']]);
  });

  it('are read once the graph is drawn, then every 30 seconds while it is in view', async () => {
    requests.onRefs(refs());
    await settle();
    expect(lists()).toBe(0);
    requests.onGraphShown();
    await settle();
    // Of both repositories.
    expect(lists()).toBe(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lists()).toBe(4);
    // The same isn't posted again.
    expect(data()).toHaveLength(1);
    visible = false;
    requests.onVisibility();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(lists()).toBe(4);
    visible = true;
    requests.onVisibility();
    await settle();
    expect(lists()).toBe(6);
  });

  it('are read again after a push or a fetch, and at once on a refresh', async () => {
    await show();
    requests.onRefs(refs());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lists()).toBe(2);
    requests.onRefs(refs('b'));
    await settle();
    expect(lists()).toBe(4);
    requests.onRefs(refs('b'), true);
    await settle();
    expect(lists()).toBe(6);
  });

  it('are read again when the user comes back to the window, but not each time in a row', async () => {
    await show();
    await vi.advanceTimersByTimeAsync(10_000);
    requests.onWindowFocus();
    await settle();
    expect(lists()).toBe(4);
    requests.onWindowFocus();
    requests.onWindowFocus();
    await settle();
    expect(lists()).toBe(4);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lists()).toBe(6);
  });

  it('show first, and what their reviews say once that is read, again only when they change', async () => {
    decisions = { 1: 'CHANGES_REQUESTED' };
    open['o/r'] = [node(1, 'pay', { mergeable: 'CONFLICTING' }), node(3, 'main', { headRepository: { nameWithOwner: 'bob/r' } })];
    await show();
    expect(data().map(d => brief(d.open))).toEqual([[['origin', 'pay', '#1', 'open', 'conflicts']], [['origin', 'pay', '#1', 'open', 'changes-requested', 'conflicts']]]);
    const asked = () => queries.filter(q => q.includes('reviewDecision'));
    expect(asked()).toHaveLength(1);
    expect(asked()[0]).not.toContain('number: 3');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked()).toHaveLength(1);
    open['o/r'] = [node(1, 'pay', { updatedAt: '2' })];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked()).toHaveLength(2);
  });

  it('stay when they can no longer be read, and are not asked for before the limit ends', async () => {
    await show();
    failure = new ForgeError('rate-limited', 'github.com', NOW + 300_000);
    await vi.advanceTimersByTimeAsync(60_000);
    const asked = lists();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(lists()).toBe(asked);
    expect(data()).toHaveLength(1);
    failure = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lists()).toBeGreaterThan(asked);
  });

  it('are not asked for with the setting off, or of a host that is no forge', async () => {
    H.config = { showPullRequests: false };
    await show();
    expect(queries).toEqual([]);
    H.config = {};
    urls = { origin: 'https://example.com/o/r.git', fork: '' };
    requests.onSettingChanged();
    await settle();
    expect(queries).toEqual([]);
  });
});

describe('those of a branch in view', () => {
  it('are found merged or closed too, but not of a branch that goes on after a merge', async () => {
    open['o/r'] = [node(9, 'x', { baseRefName: 'staging' })];
    await show();
    byName = [node(1, 'pay', { state: 'MERGED' }), node(2, 'develop', { state: 'MERGED' }), node(3, 'staging', { state: 'MERGED' }), node(4, 'develop'), node(5, 'other', { state: 'MERGED' }), node(6, 'pay', { state: 'CLOSED' }), node(7, 'develop', { state: 'CLOSED' })];
    await requests.find(['pay', 'develop', 'staging'].map(branch => ({ remote: 'origin', branch })));
    expect(brief(found())).toEqual([['origin', 'pay', '#1', 'merged'], ['origin', 'develop', '#4', 'open'], ['origin', 'pay', '#6', 'closed']]);
  });

  it('are null when they could not be read', async () => {
    await show();
    failure = new ForgeError('offline', 'github.com');
    await requests.find([{ remote: 'origin', branch: 'pay' }]);
    expect(found()).toBeNull();
  });
});
