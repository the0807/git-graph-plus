import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { PluginBridge } from '../../frame/worker-session';
import type { Events } from '../../worker/protocol';
import { text } from '../../worker/strings';
import { SidebarConnection } from '../connection';

const failure = (code: string, message = code) => Object.assign(new Error(message), { code });

function setup() {
  const listeners = new Map<string, (payload: unknown) => void>();
  const requests: Array<[string, Record<string, unknown>]> = [];
  const state = { session: '', posted: 0, visible: true, seq: 0, fail: {} as Record<string, Error | undefined>, answer: {} as Record<string, unknown>, holdOpen: null as Promise<void> | null };
  const bridge: PluginBridge = {
    async request(name: string, input: unknown) {
      requests.push([name, input as Record<string, unknown>]);
      const { session } = (input ?? {}) as { session?: string };
      if (name === 'gg.sidebar.open') {
        await state.holdOpen;
        if (state.fail[name]) throw state.fail[name];
        state.session = session!;
        state.seq = state.posted = 0;
        return null as never;
      }
      if (name === 'gg.ping') return (session === state.session ? { status: 'alive', seq: state.posted } : { status: 'unknown' }) as never;
      const err = state.fail[name];
      if (err) throw err;
      return (state.answer[name] ?? null) as never;
    },
    on: (event, handler) => { listeners.set(event, handler as (payload: unknown) => void); },
  };
  const deliver = vi.fn();
  const notify = vi.fn();
  const failed = vi.fn();
  const connection = new SidebarConnection(bridge, 'en', {
    deliver, onNotify: notify, onFailed: failed, onTask: async () => null, isVisible: () => state.visible,
  });
  const post = <K extends keyof Events>(event: K, payload: Events[K]) => listeners.get(event)!(payload);
  const message = (value: unknown) => post('gg.msg', { chunks: [{ session: state.session, seq: ++state.seq, index: 0, total: 1, gzip: false, part: JSON.stringify(value) }] });
  const opens = () => requests.filter(([name]) => name === 'gg.sidebar.open').map(([, input]) => input.workspaceId);
  const settle = () => vi.advanceTimersByTimeAsync(0);
  return { state, requests, connection, deliver, notify, failed, post, message, opens, settle };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('SidebarConnection', () => {
  it('opens again once a server is chosen, and hands over why it could not be', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.message({ type: 'sidebar.state' });
    await t.settle();
    const problem = { message: 'no', detail: '' };
    t.state.answer['gg.sidebar.server'] = problem;
    expect(await t.connection.chooseServer('web')).toEqual(problem);
    expect(t.opens()).toHaveLength(1);
    t.state.answer = {};
    expect(await t.connection.chooseServer('web')).toBeNull();
    await t.settle();
    expect(t.opens()).toEqual(['w1', 'w1']);
    expect(t.requests.find(([name]) => name === 'gg.sidebar.server')?.[1]).toMatchObject({ choice: 'web' });
    t.message({ type: 'sidebar.state' });
    await t.settle();
    t.state.fail['gg.sidebar.server'] = failure('unavailable', 'gone');
    expect(await t.connection.chooseServer('web')).toMatchObject({ detail: 'gone' });
  });

  it('does not choose the server of a workspace that is not shown yet', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.message({ type: 'sidebar.state' });
    await t.settle();
    // The panel still has the picker of w1.
    t.connection.show({ workspaceId: 'w2' });
    await t.settle();
    expect(await t.connection.chooseServer('web')).toEqual({ message: text('serverNotChanged', 'en'), detail: '' });
    expect(t.requests.some(([name]) => name === 'gg.sidebar.server')).toBe(false);
  });

  it('opens the workspace that came into view again when the server is chosen: it can be on the same one', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.message({ type: 'sidebar.state' });
    await t.settle();
    const chosen = t.connection.chooseServer('web');
    t.connection.show({ workspaceId: 'w2' });
    expect(await chosen).toBeNull();
    await t.settle();
    expect(t.opens()).toEqual(['w1', 'w2', 'w2']);
  });

  it('asks again when another workspace comes into view, not when only its terminals change', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.connection.show({ workspaceId: 'w2' });
    await t.settle();
    t.connection.show(null);
    await t.settle();
    expect(t.opens()).toEqual(['w1', 'w2', null]);
  });

  it('delivers the messages of its session, and its notices', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.message({ type: 'sidebar.rows', view: 'tags', rows: [] });
    await t.settle();
    expect(t.deliver).toHaveBeenCalledWith({ type: 'sidebar.rows', view: 'tags', rows: [] });
    t.post('gg.notify', { session: 'another', level: 'info', message: 'not mine' });
    t.post('gg.notify', { session: t.state.session, level: 'info', message: 'mine' });
    expect(t.notify.mock.calls).toEqual([['info', 'mine']]);
  });

  it('opens again after a lost message, and when the worker does not know it', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.state.seq++;
    t.message({ type: 'sidebar.rows', view: 'tags', rows: [] });
    await t.settle();
    expect(t.opens()).toEqual(['w1', 'w1']);
    t.state.session = 'the worker restarted';
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.opens()).toEqual(['w1', 'w1', 'w1']);
  });

  it('says a command was not run, and does not send it again', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.state.fail['gg.sidebar.run'] = failure('conflict');
    t.connection.run('gitGraphPlus.fetch', 'branches', null);
    await t.settle();
    expect(t.notify.mock.calls).toEqual([['error', text('actionNotRun', 'en')]]);
    expect(t.opens()).toEqual(['w1', 'w1']);
    t.state.fail = {};
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.requests.filter(([name]) => name === 'gg.sidebar.run')).toHaveLength(1);
  });

  it('says a command may have run when its answer is lost', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.state.fail['gg.sidebar.run'] = failure('timeout');
    t.connection.run('gitGraphPlus.fetch', 'branches', null);
    await t.settle();
    expect(t.notify.mock.calls).toEqual([['error', text('actionInterrupted', 'en')]]);
  });

  it('runs nothing while it opens', async () => {
    const t = setup();
    let open = () => {};
    t.state.holdOpen = new Promise(resolve => { open = resolve; });
    t.connection.show({ workspaceId: 'w1' });
    t.connection.click('tags', 'tag:v1');
    await t.settle();
    expect(t.notify.mock.calls).toEqual([['error', text('actionNotRun', 'en')]]);
    open();
    await t.settle();
    expect(t.requests.map(([name]) => name)).toEqual(['gg.sidebar.open']);
  });

  it('tells why it failed to open, tries again by itself, and at once when asked', async () => {
    const t = setup();
    t.state.fail['gg.sidebar.open'] = failure('action_failed', 'no worker');
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    expect(t.failed.mock.calls).toEqual([[`${text('connectionFailed', 'en')} no worker`]]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.opens()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.opens()).toHaveLength(2);
    t.state.fail = {};
    t.connection.retry();
    await t.settle();
    expect(t.opens()).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.opens()).toHaveLength(3);
  });

  it('is not disturbed by the failure of a workspace left meanwhile', async () => {
    const t = setup();
    let open = () => {};
    t.state.holdOpen = new Promise(resolve => { open = resolve; });
    t.state.fail['gg.sidebar.open'] = failure('conflict');
    t.connection.show({ workspaceId: 'w1' });
    t.state.holdOpen = null;
    await t.settle();
    t.state.fail = {};
    t.connection.show({ workspaceId: 'w2' });
    await t.settle();
    t.state.fail['gg.sidebar.open'] = failure('conflict');
    open();
    await t.settle();
    expect(t.failed).not.toHaveBeenCalled();
  });

  it('tells the worker whether it is in view', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    const told = () => t.requests.filter(([name]) => name === 'gg.visible').map(([, input]) => input.visible);
    expect(told()).toEqual([]);
    t.state.visible = false;
    t.connection.hidden();
    await t.settle();
    t.state.visible = true;
    t.connection.shown();
    await t.settle();
    expect(told()).toEqual([false, true]);
  });

  it('asks the worker for the workspace that Orca does not name', async () => {
    const t = setup();
    t.state.answer['gg.sidebar.workspace'] = 'far1';
    t.connection.show({});
    await t.settle();
    // Its terminals changed.
    t.connection.show({});
    await t.settle();
    expect(t.opens()).toEqual(['far1']);
    t.state.answer['gg.sidebar.workspace'] = 'far2';
    t.connection.show({});
    await t.settle();
    expect(t.opens()).toEqual(['far1', 'far2']);
    // The answer comes after the person moved on.
    t.connection.show({});
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    expect(t.opens()).toEqual(['far1', 'far2', 'w1']);
  });

  it('asks on a retry which workspace is in view when it knew of none', async () => {
    const t = setup();
    t.connection.show(null);
    await t.settle();
    t.state.answer['gg.sidebar.workspace'] = 'far1';
    t.connection.retry();
    await t.settle();
    expect(t.opens()).toEqual([null, 'far1']);
  });

  it('asks for it again on a retry', async () => {
    const t = setup();
    t.state.fail['gg.sidebar.workspace'] = failure('unavailable');
    t.connection.show({});
    await t.settle();
    expect(t.failed).toHaveBeenCalled();
    t.state.fail = {};
    t.state.answer['gg.sidebar.workspace'] = 'far1';
    t.connection.retry();
    await t.settle();
    expect(t.opens()).toEqual(['far1']);
  });

  it('waits until it is shown when its session ends out of view', async () => {
    const t = setup();
    t.connection.show({ workspaceId: 'w1' });
    await t.settle();
    t.state.visible = false;
    t.state.session = 'gone';
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.opens()).toHaveLength(1);
    t.state.visible = true;
    t.connection.shown();
    await t.settle();
    expect(t.opens()).toHaveLength(2);
  });
});
