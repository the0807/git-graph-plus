import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const H = vi.hoisted(() => ({ config: {} as Record<string, unknown> }));
vi.mock('vscode', () => ({
  l10n: { t: (id: string) => id },
  workspace: { getConfiguration: () => ({ get: (key: string, fallback: unknown) => H.config[key] ?? fallback }) },
}));

import type { GitService } from '../../git/git-service';
import type { BranchData, LocalBranch, RemoteBranch } from '../../git/types';
import { setHostActions } from '../../host/host-actions';
import { vscodeHostActions } from '../../host/vscode-host-actions';
import type { Connection, Disconnected } from '../../pipelines/credentials';
import { ForgeError } from '../../pipelines/http';
import type { ApiRequest, PipelinesData, RunsFilter } from '../../pipelines/types';
import type { ExtensionMessage } from '../../utils/message-bus';
import { PanelPipelines } from '../panel-pipelines';

setHostActions(vscodeHostActions);

const hash = (n: number) => n.toString(16).padStart(40, '0');
const NOW = Date.UTC(2026, 0, 2);

/** A run as GitHub's API gives it. */
const raw = (id: number, change: Record<string, unknown> = {}) => ({
  id, name: 'CI', run_number: id, status: 'completed', conclusion: 'success', head_branch: 'main', head_sha: hash(id), display_title: `c${id}`,
  actor: { login: 'ann' }, run_started_at: new Date(NOW - 86_400_000 + id * 1000).toISOString(), created_at: '', updated_at: '2026-01-01T12:00:00Z',
  html_url: 'https://github.com/o/r', workflow_id: 1, ...change,
});
const RUNNING = { status: 'in_progress', conclusion: null };

const branch = (name: string, n: number, change: Partial<LocalBranch> = {}): LocalBranch =>
  ({ name, current: false, ahead: 0, behind: 0, hash: hash(n).slice(-7), ...change });
const remoteBranch = (name: string, n: number, remote: string): RemoteBranch => ({ name, remote, hash: hash(n).slice(-7) });
const refs = (head = 1, change: Partial<BranchData> = {}): BranchData => ({
  head: { detached: false, hash: hash(head) },
  branches: [branch('main', head, { current: true, upstream: 'origin/main' }), remoteBranch('origin/main', head, 'origin')],
  tags: [], remotes: [{ name: 'origin', fetchUrl: urls.origin, pushUrl: '' }], preferredRemote: null, stashes: [], worktrees: [], ...change,
});

let urls: Record<string, string>;
/** What the forge has; a request's answer, or what it fails with. */
let runs: ReturnType<typeof raw>[];
let failure: ForgeError | null;
let mayPush: boolean;
let sent: ApiRequest[];
let posted: ExtensionMessage[];
let visible: boolean;
let attention: { away: boolean };
let pipelines: PanelPipelines;
let connection: Connection | Disconnected;
const connectTo = vi.fn(async (): Promise<Connection | Disconnected> => connection);

/** But for the few asked for beside the first page. */
const lists = () => sent.filter(r => r.path.includes('/runs?') && !r.path.includes('per_page=20'));
const data = () => posted.flatMap(m => (m.type === 'pipelinesData' ? [m.payload] : []));
const last = () => data().at(-1)!;
const ready = (d: PipelinesData = last()) => {
  if (d.state !== 'ready') throw new Error(d.state);
  return d;
};
const settle = () => vi.advanceTimersByTimeAsync(0);
async function show(head = 1): Promise<void> {
  pipelines.onRefs(refs(head));
  pipelines.onGraphShown();
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  H.config = {};
  urls = { origin: 'https://github.com/o/r.git' };
  runs = [raw(1)];
  failure = null;
  mayPush = true;
  sent = [];
  posted = [];
  visible = true;
  attention = { away: false };
  connectTo.mockClear();
  connection = {
    missing: null,
    send: async request => {
      sent.push(request);
      await Promise.resolve();
      if (failure) throw failure;
      const { path } = request;
      const query = new URLSearchParams(path.split('?')[1]);
      if (path.includes('/runs?')) {
        const sha = query.get('head_sha');
        const size = Number(query.get('per_page'));
        const from = (Number(query.get('page')) - 1) * size;
        const branch = query.get('branch');
        const status = query.get('status');
        const found = runs.filter(r => (!sha || r.head_sha === sha) && (!branch || r.head_branch === branch) && (!status || r.status === status || r.conclusion === status));
        return JSON.stringify({ workflow_runs: found.slice(from, from + size) });
      }
      if (path.includes('/jobs?')) return JSON.stringify({ jobs: [{ id: 7, name: 'test', status: 'completed', conclusion: 'failure', html_url: '' }] });
      if (path === '/repos/o/r') return JSON.stringify({ permissions: { push: mayPush } });
      return path.endsWith('/logs') ? 'Error: boom' : '';
    },
  };
  const git = {
    searchSubjects: async () => [],
    commitHashes: async (names: string[]) => names.map(n => (n === 'HEAD' || n.startsWith('refs/') ? hash(1) : n)),
  } as unknown as GitService;
  pipelines = new PanelPipelines({ gitService: git, panel: { get visible() { return visible; } }, attention, post: m => { posted.push(m); } }, connectTo);
});
afterEach(() => {
  pipelines.dispose();
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

describe('PanelPipelines: the tab opened again and again', () => {
  const reopen = async () => {
    pipelines.setInView(false);
    pipelines.setInView(true);
    await settle();
  };

  it.each([['with', 5_000], ['without', 150_000]] as const)('looks again only once the last look is old enough, %s a login', async (login, gap) => {
    if (login === 'without') connection = { ...connection as Connection, missing: { cli: 'gh', installed: true, canSignIn: true } };
    await show();
    sent = [];
    for (let i = 0; i < 5; i++) await reopen();
    await vi.advanceTimersByTimeAsync(gap - 1);
    expect(lists()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(lists()).toHaveLength(1);
  });

  it('looks at once for a page that was loaded again and knows nothing', async () => {
    await show();
    pipelines.onWebviewReady();
    posted = [];
    pipelines.setInView(true);
    await settle();
    expect(ready().runs).toHaveLength(1);
  });
});

describe('PanelPipelines: who may run pipelines again', () => {
  const asked = () => sent.filter(r => r.path === '/repos/o/r');

  it('asks once, when the tab is opened', async () => {
    await show();
    expect([asked(), ready().mayChange]).toEqual([[], false]);
    pipelines.setInView(true);
    await settle();
    expect(ready().mayChange).toBe(true);
    await pipelines.load({});
    await settle();
    expect(asked()).toHaveLength(1);
  });

  it('says no without the permission or a login, and asks again after a failure', async () => {
    mayPush = false;
    pipelines.setInView(true);
    await show();
    expect([asked().length, ready().mayChange]).toEqual([1, false]);

    const { send } = connection as Connection;
    connection = { missing: { cli: 'gh', installed: false, canSignIn: true }, send };
    await pipelines.reconnect();
    await settle();
    expect([asked().length, ready().mayChange]).toEqual([1, false]);

    mayPush = true;
    let broken = true;
    connection = { missing: null, send: async r => { if (broken && r.path === '/repos/o/r') throw new ForgeError('offline', 'x'); return send(r); } };
    await pipelines.reconnect();
    await settle();
    expect(ready()).toMatchObject({ mayChange: false, runs: [{ id: '1' }] });
    broken = false;
    await pipelines.load({});
    await settle();
    expect(ready().mayChange).toBe(true);
  });
});

describe('PanelPipelines: the first look', () => {
  it('goes on when the tab is opened meanwhile, instead of starting over', async () => {
    let connected = () => {};
    connectTo.mockImplementationOnce(() => new Promise(resolve => { connected = () => resolve(connection); }));
    await show();
    pipelines.setInView(true);
    await settle();
    connected();
    await settle();
    expect(connectTo).toHaveBeenCalledTimes(1);
    expect(lists()).toHaveLength(1);
    expect(ready().runs).toHaveLength(1);
    expect(posted).toContainEqual({ type: 'pipelinesPolled' });
  });

  it('shows the latest runs before it has asked for the current commit\'s', async () => {
    runs = Array.from({ length: 60 }, (_, i) => raw(60 - i));
    const { send } = connection as Connection;
    let answer = () => {};
    const held = new Promise<void>(resolve => { answer = resolve; });
    (connection as Connection).send = async r => { if (r.path.includes('head_sha')) await held; return send(r); };
    await show(1);
    expect(ready().runs.map(r => r.id)).toEqual(Array.from({ length: 50 }, (_, i) => String(60 - i)));
    answer();
    await settle();
    // The very latest, the page they are on, and the commit's.
    expect(data()).toHaveLength(3);
    expect(ready().runs).toHaveLength(51);
    expect(ready()).toMatchObject({ hasMore: true });
  });
});

describe('PanelPipelines: the very latest runs', () => {
  let answer: () => void;
  beforeEach(() => {
    runs = Array.from({ length: 60 }, (_, i) => raw(60 - i));
    const { send } = connection as Connection;
    const held = new Promise<void>(resolve => { answer = resolve; });
    (connection as Connection).send = async r => { if (r.path.includes('per_page=50')) await held; return send(r); };
  });

  it('shows them before the page they are on, and says how far back they go', async () => {
    await show(60);
    expect(ready()).toMatchObject({ hasMore: false, coveredFrom: raw(41).run_started_at });
    expect(ready().runs).toHaveLength(20);
    // The tab doesn't start over.
    pipelines.setInView(true);
    answer();
    await settle();
    // With that of HEAD, which is further back.
    expect(ready().runs).toHaveLength(51);
    expect([ready().hasMore, ready().coveredFrom]).toEqual([true, undefined]);
    await pipelines.load({});
    expect(sent.filter(r => r.path.includes('per_page=20'))).toHaveLength(1);
    expect(connectTo).toHaveBeenCalledTimes(1);
  });

  it('says what is wrong when the page then fails', async () => {
    await show(60);
    failure = new ForgeError('offline', 'x');
    answer();
    await settle();
    expect(ready()).toMatchObject({ problem: { kind: 'offline' }, hasMore: false, coveredFrom: raw(41).run_started_at });
    failure = null;
    await pipelines.load({});
    expect([ready().runs.length, ready().coveredFrom]).toEqual([51, undefined]);
  });

  it('looks once when the tab is opened before the graph and its refs are there', async () => {
    let connected = () => {};
    connectTo.mockImplementationOnce(() => new Promise(resolve => { connected = () => resolve(connection); }));
    pipelines.onRefs(refs(60));
    pipelines.setInView(true);
    await settle();
    pipelines.onRefs(refs(60), true);
    pipelines.onGraphShown();
    connected();
    await settle();
    expect(ready().runs).toHaveLength(20);
    answer();
    await settle();
    expect(lists().filter(r => !r.path.includes('head_sha'))).toHaveLength(1);
  });

  it('finds the login while the graph is being read, but posts nothing yet', async () => {
    pipelines.onRefs(refs(60));
    await settle();
    expect([connectTo.mock.calls.length, sent, data()]).toEqual([1, [], []]);
    pipelines.onGraphShown();
    await settle();
    expect(connectTo).toHaveBeenCalledTimes(1);
    expect(ready().runs).toHaveLength(20);
    answer();
  });
});

describe('PanelPipelines: older commits', () => {
  beforeEach(() => { runs = Array.from({ length: 60 }, (_, i) => raw(60 - i)); });

  it('gives the runs of the commits asked for', async () => {
    await show(60);
    const { send } = connection as Connection;
    const answer = { data: { repository: { c0: { checkSuites: { nodes: [{ status: 'COMPLETED', conclusion: 'SUCCESS', branch: null, workflowRun: { databaseId: 3, runNumber: 3, url: '', createdAt: 'a', updatedAt: 'b', workflow: { name: 'CI', databaseId: 1 } } }] } } } } };
    (connection as Connection).send = async r => (r.path === '/graphql' ? JSON.stringify(answer) : send(r));
    await pipelines.findRuns('origin', [hash(3)]);
    expect(posted.at(-1)).toMatchObject({ type: 'commitPipelines', payload: { remote: 'origin', hashes: [hash(3)], runs: [{ id: '3', hash: hash(3), state: 'passed' }] } });
    await expect(pipelines.findRuns('origin', ['") { evil }'])).rejects.toThrow();
  });

  it('says so when they could not be read, and keeps following the list', async () => {
    await show(60);
    failure = new ForgeError('rate-limited', 'x');
    await pipelines.findRuns('origin', [hash(3)]);
    expect(posted.at(-1)).toMatchObject({ type: 'commitPipelines', payload: { runs: null } });
    failure = null;
    const asked = lists().length;
    await pipelines.load({});
    expect(lists().length).toBeGreaterThan(asked);
  });

  it('always answers, also without asking the forge', async () => {
    await show(60);
    const answered = async (remote: string) => { posted = []; await pipelines.findRuns(remote, [hash(3)]); return posted.flatMap(m => (m.type === 'commitPipelines' ? [m.payload] : [])); };
    const none = (remote: string) => [{ remote, hashes: [hash(3)], runs: null }];
    expect(await answered('other')).toEqual(none('other'));
    failure = new ForgeError('rate-limited', 'x');
    await pipelines.load({});
    sent = [];
    expect(await answered('origin')).toEqual(none('origin'));
    expect(sent).toEqual([]);
  });

  it('asks about the current commit when the list may lack some of its runs', async () => {
    runs = [...Array.from({ length: 50 }, (_, i) => raw(100 - i, { head_sha: hash(i === 0 ? 1 : 100 - i) })), raw(5, { head_sha: hash(1), conclusion: 'failure' })];
    await show(1);
    expect(ready().runs.filter(r => r.hash === hash(1)).map(r => r.state)).toEqual(['passed', 'failed']);
  });

  it('adds the runs of an opened commit to the list, and keeps them there', async () => {
    await show(60);
    expect(ready().runs.some(r => r.id === '3')).toBe(false);
    await pipelines.load({ hash: hash(3) });
    expect(ready().runs.some(r => r.id === '3')).toBe(true);
    await pipelines.load({});
    expect(ready().runs.some(r => r.id === '3')).toBe(true);
    await expect(pipelines.load({ hash: 'x&y' })).rejects.toThrow();
  });
});

describe('PanelPipelines: what it asks for again', () => {
  const NO_LOGIN = { missing: { cli: 'gh', installed: false, canSignIn: true } } as const;
  /** The list requests of the next look, which comes within `wait`. */
  const nextLook = async (wait: number) => { sent = []; await vi.advanceTimersByTimeAsync(wait); return lists().map(r => /head_sha=0*(\w+)/.exec(r.path)?.[1] ?? 'first'); };
  const end = (from: number, to: number) => { for (const r of runs) if (r.id >= from && r.id <= to) Object.assign(r, { status: 'completed', conclusion: 'success' }); };

  it('keeps every loaded run while many are going on, and hears of each one\'s end', async () => {
    runs = Array.from({ length: 120 }, (_, i) => raw(120 - i, i % 3 ? RUNNING : {}));
    await show(120);
    pipelines.setInView(true);
    await pipelines.load({ more: true });
    // Two pages, and the current commit's.
    expect(ready().runs).toHaveLength(101);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ready().runs).toHaveLength(101);
    end(1, 120);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(ready().runs.map(r => r.state)).toEqual(Array(101).fill('passed'));
    expect(await nextLook(30_000)).toEqual(['first']);
  });

  it('spends one request a look without a login', async () => {
    connection = { ...(connection as Connection), ...NO_LOGIN };
    runs = Array.from({ length: 60 }, (_, i) => raw(60 - i, i === 0 ? { ...RUNNING, head_sha: hash(1) } : {}));
    await show();
    expect(lists()).toHaveLength(1);
    expect(await nextLook(150_000)).toEqual(['first']);
  });

  it('leaves commits whose runs have ended alone, and their runs on the list', async () => {
    runs = Array.from({ length: 70 }, (_, i) => raw(70 - i, i === 0 ? RUNNING : {}));
    await show(1);
    pipelines.setInView(true);
    await pipelines.load({ hash: hash(3) });
    expect(await nextLook(10_000)).toEqual(['first']);
    runs = [raw(71, { ...RUNNING, run_started_at: new Date(NOW).toISOString() }), ...runs];
    await pipelines.onPushed([hash(71)]);
    expect(await nextLook(5_000)).toEqual(['first', '47']);
    end(71, 71);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await nextLook(10_000)).toEqual(['first']);
    expect(ready().runs.map(r => r.id)).toEqual(expect.arrayContaining(['71', '3', '1']));
  });

  it('hears of an older run that waited for somebody: seldom, or when the user asks', async () => {
    runs = Array.from({ length: 70 }, (_, i) => raw(70 - i, i > 65 ? { status: 'waiting', conclusion: null } : {}));
    await show(70);
    await pipelines.load({ more: true });
    const state = (id: string) => ready().runs.find(r => r.id === id)?.state;
    expect(state('4')).toBe('pending');
    end(4, 4);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(state('4')).toBe('passed');
    end(3, 3);
    await pipelines.load({});
    expect(state('3')).toBe('passed');
  });

  it('finds another login for a run\'s jobs too, but never cancels twice', async () => {
    runs = [raw(1, RUNNING)];
    await show();
    const { send } = connection as Connection;
    let refused = 1;
    (connection as Connection).send = async request => {
      if (refused-- <= 0) return send(request);
      sent.push(request);
      throw new ForgeError('unauthorized', 'x');
    };
    expect((await pipelines.jobs('origin', '1')).jobs).toHaveLength(1);
    expect(connectTo).toHaveBeenCalledTimes(2);
    refused = 1;
    await expect(pipelines.cancel('origin', '1')).rejects.toThrow();
    expect(sent.filter(r => r.method === 'POST')).toHaveLength(1);
    await pipelines.cancel('origin', '1');
    expect(connectTo).toHaveBeenCalledTimes(3);
  });

  it('looks again within the hour, whatever time a server names', async () => {
    await show();
    failure = new ForgeError('rate-limited', 'x', NOW * 1000);
    await pipelines.load();
    expect(ready().problem).toEqual({ kind: 'rate-limited', until: NOW + 3_600_000 });
    expect(await nextLook(3_599_000)).toEqual([]);
    failure = null;
    expect(await nextLook(1_000)).toEqual(['first']);
  });

  it('keeps the jobs of an ended pipeline though one of them waits for somebody', async () => {
    await show();
    const { send } = connection as Connection;
    let asked = 0;
    (connection as Connection).send = async r => (r.path.includes('/jobs?') ? (asked++, JSON.stringify({ jobs: [{ id: 7, name: 'deploy', status: 'waiting', conclusion: null, html_url: '' }] })) : send(r));
    await pipelines.jobs('origin', '1');
    await pipelines.jobs('origin', '1');
    expect(asked).toBe(1);
  });
});

describe('PanelPipelines', () => {
  it('first asks once the graph is drawn, and posts a list only when it changed', async () => {
    pipelines.onRefs(refs());
    await settle();
    expect(sent).toEqual([]);
    pipelines.onGraphShown();
    await settle();
    expect(ready()).toMatchObject({ remotes: ['origin'], remote: 'origin', forge: 'github', login: null, hasMore: false, runs: [{ id: '1', state: 'passed' }] });
    await vi.advanceTimersByTimeAsync(10_000);
    pipelines.onRefs(refs(1, { tags: [] }));
    await settle();
    expect(lists()).toHaveLength(1);
    pipelines.onRefs(refs(2));
    await settle();
    // Asked again, as the remote's branch moved; nothing new to show.
    expect(lists().length).toBeGreaterThan(1);
    expect(data()).toHaveLength(1);
    // A user who asked gets an answer all the same.
    await pipelines.load({});
    expect(data()).toHaveLength(2);
  });

  it('posts the list again to a webview that was loaded again', async () => {
    await show();
    posted = [];
    pipelines.onWebviewReady();
    pipelines.onRefs(refs(), true);
    await settle();
    expect(ready().runs).toHaveLength(1);
  });

  it('still looks after a fetch that came in while it was looking', async () => {
    await show();
    await vi.advanceTimersByTimeAsync(10_000);
    const { send } = connection as Connection;
    let answer = () => {};
    (connection as Connection).send = async request => { await new Promise<void>(resolve => { answer = resolve; }); return send(request); };
    pipelines.onRefs(refs(1), true);
    await settle();
    pipelines.onRefs(refs(1, { tags: [], branches: [branch('main', 1, { current: true, upstream: 'origin/main' }), remoteBranch('origin/main', 2, 'origin')] }));
    (connection as Connection).send = send;
    answer();
    await settle();
    const asked = lists().length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lists().length).toBeGreaterThan(asked);
  });

  it('asks nothing with the icons off, until the tab opens', async () => {
    H.config = { showPipelineStatus: false };
    await show();
    expect(connectTo).not.toHaveBeenCalled();
    pipelines.setInView(true);
    await settle();
    expect(ready().runs).toHaveLength(1);
  });

  it('follows a push until its run has ended', async () => {
    await show();
    await pipelines.onPushed([hash(9)]);
    await vi.advanceTimersByTimeAsync(5_000);
    const before = lists().length;
    runs = [raw(9, { ...RUNNING, run_started_at: new Date(NOW + 5_000).toISOString() }), raw(1)];
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lists().length).toBeGreaterThan(before);
    expect(ready().runs[0]).toMatchObject({ id: '9', state: 'running' });
    runs[0] = raw(9);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ready().runs.find(r => r.id === '9')?.state).toBe('passed');
    const asked = lists().length;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(lists()).toHaveLength(asked);
  });

  const started = (id: number, after: number) => raw(id, { ...RUNNING, run_started_at: new Date(NOW + after).toISOString() });

  it.each([
    ['a branch', () => refs(1, { branches: [branch('main', 1, { current: true, upstream: 'origin/main' }), remoteBranch('origin/main', 1, 'origin'), remoteBranch('origin/topic', 9, 'origin')] })],
    ['a tag', () => refs(1, { tags: [{ name: 'v9', hash: hash(9).slice(-7), isAnnotated: false }] })],
  ])('finds the run of %s pushed in a terminal, which starts only after the push', async (_name, pushed) => {
    await show();
    await vi.advanceTimersByTimeAsync(10_000);
    pipelines.onRefs(pushed());
    await vi.advanceTimersByTimeAsync(6_000);
    expect(ready().runs.map(r => r.id)).toEqual(['1']);
    runs = [started(9, 17_000), raw(1)];
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ready().runs[0]).toMatchObject({ id: '9', state: 'running' });
  });

  it('finds a run that nothing here tells of, with one request a look', async () => {
    await show();
    sent = [];
    runs = [started(9, 20_000), raw(1)];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ready().runs[0].id).toBe('9');
    expect(sent).toHaveLength(1);
  });

  it('does not search again for what was pushed here and has been found', async () => {
    await show();
    await pipelines.onPushed([hash(1)]);
    runs = [raw(9, { head_sha: hash(1), run_started_at: new Date(NOW + 1_000).toISOString() }), raw(1)];
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ready().runs[0].id).toBe('9');
    pipelines.onRefs(refs(1, { tags: [{ name: 'v1', hash: hash(1).slice(-7), isAnnotated: false }] }));
    const asked = lists().length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lists()).toHaveLength(asked);
  });

  it('does not keep asking a forge that refuses', async () => {
    await show();
    failure = new ForgeError('forbidden', 'x');
    await pipelines.load();
    const asked = sent.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toHaveLength(asked);
  });

  it('goes on looking when a tagged commit only has its old run', async () => {
    runs = [raw(1)];
    await show();
    await pipelines.onPushed([hash(1)]);
    const looks = async (ms: number) => { const asked = lists().length; await vi.advanceTimersByTimeAsync(ms); return lists().length - asked; };
    expect(await looks(20_000)).toBe(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await looks(60_000)).toBe(2);
  });

  it('finds the current branch\'s commit in a busy repository, and follows others\' runs slowly', async () => {
    runs = [...Array.from({ length: 50 }, (_, i) => raw(200 - i, RUNNING)), raw(1)];
    await show();
    expect(ready().runs).toHaveLength(51);
    expect(ready().runs.at(-1)?.id).toBe('1');
    const count = sent.length;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(sent).toHaveLength(count);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent.length).toBeGreaterThan(count);
  });

  it('asks about the pushed commit, not the one that is only here', async () => {
    runs = Array.from({ length: 50 }, (_, i) => raw(200 - i));
    pipelines.onRefs(refs(1, { branches: [branch('main', 2, { current: true, upstream: 'origin/main', ahead: 1 }), remoteBranch('origin/main', 1, 'origin')] }));
    pipelines.onGraphShown();
    await settle();
    expect(lists().at(-1)?.path).toContain(`head_sha=${hash(1)}`);
  });

  it('loads older runs and says when it looked while the tab is open', async () => {
    runs = Array.from({ length: 70 }, (_, i) => raw(70 - i, i === 0 ? RUNNING : {}));
    await show();
    pipelines.setInView(true);
    await settle();
    expect(ready().hasMore).toBe(true);
    await pipelines.load({ more: true });
    expect(ready()).toMatchObject({ hasMore: false });
    expect(ready().runs).toHaveLength(70);
    const count = posted.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(posted.slice(count)).toEqual([{ type: 'pipelinesPolled' }]);
  });

  it('stops while hidden and looks once when shown again', async () => {
    runs = [raw(1, RUNNING)];
    await show();
    visible = false;
    pipelines.onVisibility();
    const count = sent.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(count);
    visible = true;
  attention = { away: false };
    pipelines.onVisibility();
    await settle();
    expect(lists()).toHaveLength(2);
  });

  it('asks a public repository without a login only now and then', async () => {
    connection = { ...(connection as Connection), missing: { cli: 'gh', installed: false, canSignIn: true } };
    runs = [raw(1, RUNNING)];
    await show();
    pipelines.onVisibility();
    pipelines.onRefs(refs(2));
    await vi.advanceTimersByTimeAsync(149_000);
    expect(lists().filter(r => !r.path.includes('head_sha'))).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(lists().filter(r => !r.path.includes('head_sha'))).toHaveLength(2);
  });

  it('keeps the last list when the forge is away or wants a rest', async () => {
    await show();
    failure = new ForgeError('offline', 'x');
    await pipelines.load();
    expect(ready()).toMatchObject({ problem: { kind: 'offline' }, runs: [{ id: '1' }] });
    failure = new ForgeError('rate-limited', 'x', NOW + 30_000);
    await pipelines.load();
    expect(ready().problem).toEqual({ kind: 'rate-limited', until: NOW + 30_000 });
    const count = sent.length;
    await pipelines.load();
    expect(sent).toHaveLength(count);
    failure = null;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ready().problem).toBeUndefined();
  });

  it('says how to sign in when already the first look meets the limit', async () => {
    connection = { ...(connection as Connection), missing: { cli: 'gh', installed: false, canSignIn: true } };
    failure = new ForgeError('rate-limited', 'x', NOW + 30_000);
    await show();
    expect(ready()).toMatchObject({ runs: [], problem: { kind: 'rate-limited' }, login: { canSignIn: true } });
  });

  it('asks again at once with a login found after a limit', async () => {
    const connected = connection;
    connection = { ...(connection as Connection), missing: { cli: 'gh', installed: false, canSignIn: true } };
    await show();
    expect(ready().login).toMatchObject({ canSignIn: true, cli: { name: 'gh', installed: false } });
    expect(pipelines.missing).toEqual({ cli: 'gh', host: 'github.com' });
    failure = new ForgeError('rate-limited', 'x', NOW + 3_600_000);
    await pipelines.load();
    failure = null;
    connection = connected;
    await pipelines.reconnect();
    expect(ready()).toMatchObject({ login: null, runs: [{ id: '1' }] });
    expect(ready().problem).toBeUndefined();
    expect(pipelines.missing).toBeNull();
  });

  it('looks for another login once when this one has run out', async () => {
    await show();
    failure = new ForgeError('unauthorized', 'x');
    connectTo.mockImplementationOnce(async () => { failure = null; return connection; });
    await pipelines.load();
    expect(connectTo).toHaveBeenCalledTimes(2);
    expect(ready().problem).toBeUndefined();
  });

  it('says how to connect, and looks again only when asked or the tab opens', async () => {
    const connected = connection;
    connection = { cli: 'gh', installed: true, canSignIn: true };
    await show();
    expect(last()).toMatchObject({ state: 'disconnected', host: 'github.com', login: { canSignIn: true, cli: { name: 'gh', installed: true, login: 'gh auth login --hostname github.com' }, canRunInTerminal: true } });
    pipelines.onRefs(refs(2));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connectTo).toHaveBeenCalledTimes(1);
    connection = connected;
    await pipelines.reconnect();
    expect(ready().runs).toHaveLength(1);
  });

  it('takes the current branch\'s remote, else the main one that has pipelines', async () => {
    urls = { origin: 'https://bitbucket.org/o/r', fork: 'https://gitlab.com/g/r', up: 'https://github.com/o/r' };
    const remotes = Object.keys(urls).map(name => ({ name, fetchUrl: urls[name], pushUrl: '' }));
    connection = { cli: 'gh', installed: false, canSignIn: false };
    pipelines.onRefs(refs(1, { remotes }));
    pipelines.onGraphShown();
    await settle();
    expect(last()).toMatchObject({ remotes: ['fork', 'up'], remote: 'fork' });
    pipelines.onRefs(refs(2, { remotes, branches: [branch('main', 2, { current: true, upstream: 'up/main' }), remoteBranch('up/main', 2, 'up')] }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(last().remote).toBe('up');
    await pipelines.load({ remote: 'fork' });
    expect(last().remote).toBe('fork');
    await expect(pipelines.load({ remote: 'origin' })).rejects.toThrow();
    await expect(pipelines.jobs('nope', '1')).rejects.toThrow();
  });

  it('looks again when another remote becomes the preferred one', async () => {
    urls = { a: 'https://bitbucket.org/o/r', b: 'https://git.example.com/o/r' };
    const remotes = Object.keys(urls).map(name => ({ name, fetchUrl: urls[name], pushUrl: '' }));
    pipelines.onRefs(refs(1, { remotes }));
    pipelines.onGraphShown();
    await settle();
    expect(last()).toMatchObject({ state: 'unsupported', host: 'bitbucket.org' });
    pipelines.onRefs(refs(1, { remotes, preferredRemote: 'b' }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(last()).toMatchObject({ state: 'unsupported', host: 'git.example.com' });
  });

  it('says when no remote can have pipelines', async () => {
    urls = { origin: 'https://bitbucket.org/o/r' };
    await show();
    expect(last()).toEqual({ remotes: [], remote: null, state: 'unsupported', host: 'bitbucket.org' });
    pipelines.onRefs(refs(2, { remotes: [] }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(last()).toEqual({ remotes: [], remote: null, state: 'no-remote' });
  });

  it('drops the answer of a repository the panel has left', async () => {
    pipelines.onRefs(refs());
    pipelines.onGraphShown();
    pipelines.reset();
    await settle();
    expect(posted).toEqual([]);
  });

  it('keeps the jobs and logs of a run that has ended, until it runs again', async () => {
    await show();
    const count = () => sent.filter(r => /\/jobs/.test(r.path)).length;
    expect((await pipelines.jobs('origin', '1')).jobs).toMatchObject([{ id: '7', state: 'failed' }]);
    expect(await pipelines.log('origin', '7')).toEqual({ lines: ['Error: boom'], truncated: false, errors: [0], markedErrors: [], marks: [], colors: [] });
    await pipelines.jobs('origin', '1');
    await pipelines.log('origin', '7');
    expect(count()).toBe(2);
    await pipelines.rerun('origin', '1', 'failed');
    await pipelines.jobs('origin', '1');
    expect(count()).toBe(3);
  });

  it('keeps the jobs of an earlier attempt apart from the latest ones', async () => {
    await show();
    const { send } = connection as Connection;
    const asked: string[] = [];
    (connection as Connection).send = async r => {
      if (r.path.includes('/attempts/')) asked.push(r.path);
      return r.path.includes('/attempts/1/jobs?') ? JSON.stringify({ jobs: [{ id: 3, name: 'old', status: 'completed', conclusion: 'success', html_url: '' }] })
        : r.path.endsWith('/attempts/1') ? JSON.stringify({ id: 1, status: 'completed', conclusion: 'failure', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:01:00Z', html_url: 'u' })
          : send(r);
    };
    for (let i = 0; i < 2; i++) {
      expect((await pipelines.jobs('origin', '1', { attempt: 1 })).jobs).toMatchObject([{ id: '3' }]);
      expect((await pipelines.jobs('origin', '1')).jobs).toMatchObject([{ id: '7' }]);
      expect(await pipelines.attempts('origin', '1', 2)).toMatchObject([{ attempt: 1, state: 'failed' }]);
    }
    expect(asked).toHaveLength(2);
  });

  it('starts a run again and follows it, also while the list still has the old state', async () => {
    await show();
    await pipelines.rerun('origin', '1', 'failed');
    await settle();
    expect(sent.find(r => r.method === 'POST')?.path).toBe('/repos/o/r/actions/runs/1/rerun-failed-jobs');
    expect(vi.getTimerCount()).toBe(1);
    runs = [raw(1, RUNNING)];
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ready().runs[0].state).toBe('running');
    await pipelines.cancel('origin', '1');
    expect(sent.filter(r => r.method === 'POST').at(-1)?.path).toBe('/repos/o/r/actions/runs/1/cancel');
    await expect(pipelines.rerun('origin', '999', 'all')).rejects.toThrow();
    await expect(pipelines.rerun('origin', '1', 'x' as 'all')).rejects.toThrow();
  });

  it('starts one job of a run again and follows the run', async () => {
    await show();
    await pipelines.changeJob('origin', '1', '5', 'rerun');
    await settle();
    expect(sent.find(r => r.method === 'POST')?.path).toBe('/repos/o/r/actions/jobs/5/rerun');
    runs = [raw(1, RUNNING)];
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ready().runs[0].state).toBe('running');
    await expect(pipelines.changeJob('origin', '999', '5', 'rerun')).rejects.toThrow();
    await expect(pipelines.changeJob('origin', '1', '5', 'x' as 'rerun')).rejects.toThrow();
    expect(sent.filter(r => r.method === 'POST')).toHaveLength(1);
  });
});

describe('PanelPipelines: looking among all runs', () => {
  const filter = (change: Partial<RunsFilter> = {}): RunsFilter => ({ text: '', refs: [], requestsOnly: false, states: [], ...change });
  const OLD = filter({ refs: ['old'] });

  beforeEach(async () => {
    // The latest first, as the forge lists them; the list has the first 50, and HEAD's.
    runs = Array.from({ length: 200 }, (_, i) => raw(200 - i, i < 60 || i === 199 ? {} : { head_branch: 'old' }));
    await show(200);
  });

  it('finds those the list does not go back to, and more of them', async () => {
    expect(ready().runs.some(r => r.ref === 'old')).toBe(false);
    const first = await pipelines.search('origin', OLD, false);
    expect([first.runs.length, first.runs[0].id, first.hasMore]).toEqual([50, '140', true]);
    const more = await pipelines.search('origin', OLD, true);
    expect(more.runs).toHaveLength(100);
    // Another filter starts over.
    expect((await pipelines.search('origin', filter({ states: ['passed'] }), true)).runs).toHaveLength(50);
    // The list itself stays as it was.
    expect(ready().runs).toHaveLength(51);
  });

  it('finds a text in the names of refs, then goes on through all runs', async () => {
    const byText = filter({ text: 'old' });
    sent = [];
    const first = await pipelines.search('origin', byText, false);
    expect(lists().map(r => new URLSearchParams(r.path.split('?')[1]).get('branch'))).toEqual(['old']);
    expect([first.runs[0].id, first.hasMore]).toEqual(['140', true]);
    sent = [];
    const more = await pipelines.search('origin', byText, true);
    // The list has the first page of all.
    expect(lists().map(r => { const q = new URLSearchParams(r.path.split('?')[1]); return [q.get('branch'), q.get('page')]; })).toEqual([['old', '2'], [null, '2']]);
    expect(more.runs.some(r => r.id === '150' && r.ref === 'main')).toBe(true);
  });

  it('can run one of them again, and follows it until it ends', async () => {
    Object.assign(runs.find(r => r.id === 100)!, RUNNING);
    await pipelines.search('origin', OLD, false);
    await pipelines.rerun('origin', '100', 'all');
    await settle();
    expect(ready().runs.find(r => r.id === '100')?.state).toBe('running');
    Object.assign(runs.find(r => r.id === 100)!, { status: 'completed', conclusion: 'failure' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ready().runs.find(r => r.id === '100')?.state).toBe('failed');
  });

  it('says why it failed, and asks no more until a limit ends', async () => {
    failure = new ForgeError('rate-limited', 'x', NOW + 60_000);
    expect(await pipelines.search('origin', OLD, false)).toEqual({ runs: [], hasMore: false, failed: { kind: 'rate-limited', until: NOW + 60_000 } });
    const { length } = sent;
    await pipelines.search('origin', OLD, false);
    expect(sent).toHaveLength(length);
  });
});
