import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Chunk, Events, OpenRequest, Requests, Theme } from '../../worker/protocol';
import { text } from '../../worker/strings';
import { Connection, type ConnectionHandlers } from '../connection';
import type { PluginBridge } from '../worker-session';

/** A worker that keeps one session and can be told to misbehave. */
function fakeWorker() {
  const listeners = new Map<string, (payload: unknown) => void>();
  const opens: OpenRequest[] = [];
  const received: Array<{ type: string }> = [];
  const pings = vi.fn();
  const themes: Theme[] = [];
  const visible: boolean[] = [];
  const answers: unknown[] = [];
  const state = {
    session: null as string | null,
    seq: 0,
    parts: [] as string[],
    /** Fails the next `gg.send` with this code. */
    failSend: null as string | null,
    failOpen: null as Error | null,
    failTheme: null as string | null,
    failVisible: false,
    delay: 0,
    /** Runs while the worker answers `gg.open`. */
    onOpen: null as (() => void) | null,
    onTry: null as (() => void) | null,
    posted: 0,
  };
  const reject = (code: string) => Object.assign(new Error(code), { code });
  const bridge: PluginBridge = {
    async request(name: string, input: unknown) {
      if (name === 'gg.open') {
        state.onTry?.();
        if (state.failOpen) throw state.failOpen;
        opens.push(input as OpenRequest);
        state.session = (input as OpenRequest).session;
        state.seq = 0;
        state.posted = 0;
        state.onOpen?.();
        return null as never;
      }
      if (name === 'gg.theme') {
        const code = state.failTheme;
        if (code) { state.failTheme = null; throw reject(code); }
        themes.push((input as Requests['gg.theme']['input']).theme);
        return null as never;
      }
      if (name === 'gg.visible') {
        if (state.failVisible) { state.failVisible = false; throw reject('timeout'); }
        visible.push((input as Requests['gg.visible']['input']).visible);
        return null as never;
      }
      if (name === 'gg.answer') {
        answers.push(input);
        return null as never;
      }
      if (name === 'gg.ping') {
        pings();
        return ((input as Requests['gg.ping']['input']).session === state.session ? { status: 'alive', seq: state.posted } : { status: 'unknown' }) as never;
      }
      const chunk = input as Chunk;
      if (state.delay) await new Promise(r => setTimeout(r, state.delay));
      const code = state.failSend;
      if (code) { state.failSend = null; throw reject(code); }
      if (chunk.session !== state.session) throw reject('conflict');
      state.parts.push(chunk.part);
      if (state.parts.length === chunk.total) received.push(JSON.parse(state.parts.splice(0).join('')) as { type: string });
      return null as never;
    },
    on: (event, handler) => { listeners.set(event, handler as (payload: unknown) => void); },
  };
  const post = <K extends keyof Events>(event: K, payload: Events[K]) => listeners.get(event)!(payload);
  const message = (value: unknown, session = state.session!) =>
    post('gg.msg', { chunks: [{ session, seq: ++state.seq, index: 0, total: 1, gzip: false, part: JSON.stringify(value) }] });
  return { bridge, state, opens, received, pings, themes, visible, answers, post, message, types: () => received.map(m => m.type) };
}

async function connect() {
  const worker = fakeWorker();
  const delivered: Array<{ type: string; payload?: unknown }> = [];
  const onNotify = vi.fn();
  const onTask = vi.fn<ConnectionHandlers['onTask']>(async () => 'done');
  const tab = { visible: true, theme: 'dark' as Theme };
  const connection = new Connection(worker.bridge, { deliver: m => { delivered.push(m as { type: string }); }, onNotify, onTask, isVisible: () => tab.visible, theme: () => tab.theme });
  await connection.open({ repo: '/repo', folder: '/' }, 'ko');
  return { worker, delivered, onNotify, onTask, connection, tab };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const notRun = { type: 'error', payload: { message: text('actionNotRun', 'ko') } };
const interrupted = { type: 'error', payload: { message: text('actionInterrupted', 'ko') } };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('Connection', () => {
  it('opens the repository in the tab\'s language', async () => {
    const { worker } = await connect();
    expect(worker.opens).toEqual([{ session: expect.stringMatching(/^[0-9a-f]{32}$/), repo: '/repo', folder: '/', language: 'ko', theme: 'dark' }]);
  });

  it('passes on why the first open failed', async () => {
    const worker = fakeWorker();
    worker.state.failOpen = new Error('no');
    const connection = new Connection(worker.bridge, { deliver: vi.fn(), onNotify: vi.fn(), onTask: vi.fn(), isVisible: () => true, theme: () => 'dark' });
    await expect(connection.open({ repo: '/repo', folder: '/' }, 'ko')).rejects.toThrow('no');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(worker.pings).not.toHaveBeenCalled();
  });

  it('sends requests one after another, in order, and large ones in parts', async () => {
    const { worker, connection } = await connect();
    worker.state.delay = 50;
    connection.send({ type: 'a', payload: 'x'.repeat(50_000) } as { type: string });
    connection.send({ type: 'b' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(worker.types()).toEqual(['a', 'b']);
  });

  it('answers what the worker asks, but not for a session that is over', async () => {
    const { worker, onTask, delivered } = await connect();
    const task = { kind: 'copy', text: 'x' };
    worker.message({ type: 'gg.task', id: 7, task });
    await settle();
    expect(onTask).toHaveBeenCalledWith(task, expect.any(AbortSignal));
    expect(worker.answers).toEqual([{ session: worker.state.session, id: 7, answer: 'done' }]);
    expect(delivered).toEqual([]);

    let press = (_answer: string) => {};
    onTask.mockImplementationOnce(() => new Promise(resolve => { press = resolve; }));
    worker.message({ type: 'gg.task', id: 8, task });
    await settle();
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(onTask.mock.lastCall![1].aborted).toBe(true);
    press('done');
    await settle();
    expect(worker.answers).toHaveLength(1);
  });

  it('delivers the current session\'s messages only', async () => {
    const { worker, delivered } = await connect();
    worker.message({ type: 'mine' });
    worker.post('gg.msg', { chunks: [{ session: 'other', seq: 1, index: 0, total: 1, gzip: false, part: '{"type":"other"}' }] });
    await settle();
    expect(delivered).toEqual([{ type: 'mine' }]);
  });

  it('checks every 20 seconds, and reopens a session the worker does not know with the last filters', async () => {
    const { worker, connection, delivered } = await connect();
    const getLog = { type: 'getLog', payload: { branches: ['main'] } };
    connection.send({ type: 'getLog' });
    connection.send(getLog);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.pings).toHaveBeenCalledTimes(1);
    expect(worker.opens).toHaveLength(1);
    worker.state.session = null; // the worker restarted
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.opens).toHaveLength(2);
    expect(worker.opens[1]).toMatchObject({ repo: '/repo', folder: '/', resume: { getLog, repo: '/repo' } });
    expect(worker.opens[1].session).not.toBe(worker.opens[0].session);
    worker.message({ type: 'fullRefresh' });
    await settle();
    // Nothing was running, so there is nothing to warn about.
    expect(delivered).toEqual([{ type: 'fullRefresh' }]);
  });

  it('tells a new session that the pipelines are in view', async () => {
    const { worker, connection } = await connect();
    const inView = { type: 'setPipelinesInView', payload: { inView: true } };
    connection.send(inView);
    await settle();
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(20_000);
    await settle();
    expect(worker.types()).toEqual(['setPipelinesInView', 'setPipelinesInView']);
    connection.send({ type: 'setPipelinesInView', payload: { inView: false } } as { type: string });
    await settle();
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.types()).toHaveLength(3);
  });

  it('reopens at once and asks again, but does not run an action the user chose before', async () => {
    const { worker, connection, delivered } = await connect();
    worker.state.session = null;
    connection.send({ type: 'getStats' });
    connection.send({ type: 'deleteTag' });
    await settle();
    expect(worker.opens).toHaveLength(2);
    expect(worker.types()).toEqual(['getStats']);
    expect(delivered).toEqual([notRun]);
  });

  it('says that a refused action was not run', async () => {
    const { worker, connection, delivered } = await connect();
    worker.state.session = null;
    connection.send({ type: 'push' });
    await settle();
    expect(worker.types()).toEqual([]);
    expect(delivered).toEqual([notRun]);
  });

  it('resumes in the repository the tab had switched to, without the filters of the one before', async () => {
    const { worker, connection } = await connect();
    connection.send({ type: 'getLog', payload: { branches: ['main'] } } as { type: string });
    worker.message({ type: 'repoChanged', payload: { what: 'repo' } });
    worker.message({ type: 'repoList', payload: { repos: [], active: '/repo/sub' } });
    await settle();
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.opens[1]).toMatchObject({ repo: '/repo', folder: '/', resume: { getLog: null, repo: '/repo/sub' } });
  });

  it.each(['opening', 'reopening'])('recovers from a message lost while %s', async when => {
    const worker = fakeWorker();
    const connection = new Connection(worker.bridge, { deliver: vi.fn(), onNotify: vi.fn(), onTask: vi.fn(), isVisible: () => true, theme: () => 'dark' });
    const loseOne = () => { worker.state.onOpen = null; worker.state.seq++; worker.message({ type: 'late' }); };
    if (when === 'opening') worker.state.onOpen = loseOne;
    await connection.open({ repo: '/repo', folder: '/' }, 'ko');
    if (when === 'reopening') {
      worker.state.onOpen = loseOne;
      worker.state.session = null;
      await vi.advanceTimersByTimeAsync(20_000);
    }
    connection.send({ type: 'getStats' });
    await settle();
    expect(worker.opens).toHaveLength(when === 'opening' ? 2 : 3);
    expect(worker.types()).toEqual(['getStats']);
  });

  it('notices that the last message was lost', async () => {
    const { worker } = await connect();
    worker.message({ type: 'a' });
    worker.state.posted = 1;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(worker.opens).toHaveLength(1);
    worker.state.posted = 2;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.opens).toHaveLength(2);
  });

  it('does not keep actions for later while the worker is away', async () => {
    const { worker, connection, delivered } = await connect();
    worker.state.session = null;
    worker.state.failOpen = new Error('unavailable');
    await vi.advanceTimersByTimeAsync(20_000);
    connection.send({ type: 'deleteBranch' });
    await settle();
    expect(delivered).toEqual([notRun]);
    worker.state.failOpen = null;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(worker.opens).toHaveLength(2);
    expect(worker.types()).toEqual([]);
  });

  it('does not repeat a request that may have run, and says so', async () => {
    const { worker, connection, delivered } = await connect();
    worker.state.failSend = 'timeout';
    connection.send({ type: 'merge' });
    await settle();
    expect(worker.types()).toEqual([]);
    expect(delivered).toEqual([interrupted]);
    expect(worker.pings).toHaveBeenCalledTimes(1);
  });

  it.each(['push', 'merge'])('reports a %s still running when the session ends', async type => {
    const { worker, connection, delivered } = await connect();
    connection.send({ type });
    await settle();
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(delivered).toEqual([interrupted]);
    expect(worker.types()).toEqual([type]);
  });

  it('says nothing about an action that had finished, or about a view request', async () => {
    const { worker, connection, delivered } = await connect();
    connection.send({ type: 'merge' });
    connection.send({ type: 'getStats' });
    await settle();
    const complete = { type: 'operationComplete', payload: { operation: 'merge' } };
    worker.message(complete);
    worker.message({ type: 'gg.done', seq: 1 });
    await settle();
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(20_000);
    // `gg.done` is not the app's business.
    expect(delivered).toEqual([complete]);
  });

  it('reopens when a message was lost', async () => {
    const { worker, delivered } = await connect();
    worker.state.seq++;
    worker.message({ type: 'late' });
    await settle();
    expect(worker.opens).toHaveLength(2);
    expect(delivered).toEqual([]);
  });

  it('holds messages while reopening', async () => {
    const { worker, connection } = await connect();
    worker.state.seq++;
    worker.message({ type: 'late' });
    connection.send({ type: 'getStats' });
    await settle();
    expect(worker.types()).toEqual(['getStats']);
  });

  it('says once why it cannot reconnect, and tries less and less often', async () => {
    const { worker, onNotify } = await connect();
    const tries: number[] = [];
    const start = Date.now();
    worker.state.session = null;
    worker.state.failOpen = new Error('the reason');
    worker.state.onTry = () => { tries.push((Date.now() - start) / 1_000); };
    await vi.advanceTimersByTimeAsync(1_300_000);
    expect(tries).toEqual([20, 40, 80, 160, 320, 620, 920, 1220]);
    expect(onNotify.mock.calls).toEqual([['error', `${text('connectionFailed', 'ko')} the reason`]]);

    worker.state.failOpen = null;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(worker.opens).toHaveLength(2);
  });

  it('tries again at once when the user does something, or comes back to the tab', async () => {
    const { worker, connection, delivered } = await connect();
    worker.state.session = null;
    worker.state.failOpen = new Error('unavailable');
    await vi.advanceTimersByTimeAsync(200_000);
    worker.state.failOpen = null;
    connection.send({ type: 'push' });
    await settle();
    expect(worker.opens).toHaveLength(2);
    expect(delivered).toEqual([notRun]);

    worker.state.session = null;
    worker.state.failOpen = new Error('unavailable');
    await vi.advanceTimersByTimeAsync(200_000);
    worker.state.failOpen = null;
    connection.shown();
    await settle();
    expect(worker.opens).toHaveLength(3);
  });

  it('keeps its session while hidden', async () => {
    const { worker, connection, tab } = await connect();
    tab.visible = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(worker.pings).toHaveBeenCalledTimes(3);
    tab.visible = true;
    connection.shown();
    await settle();
    expect(worker.opens).toHaveLength(1);
  });

  it('tells the worker whether it is in view, also when that changed while opening', async () => {
    const { worker, connection, tab } = await connect();
    tab.visible = false;
    connection.hidden();
    await settle();
    tab.visible = true;
    connection.shown();
    await settle();
    expect(worker.visible).toEqual([false, true]);

    // Lost: told again with the next check.
    worker.state.failVisible = true;
    tab.visible = false;
    connection.hidden();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.visible).toEqual([false, true, false]);

    // A new session is taken to be in view.
    worker.state.onOpen = () => { worker.state.onOpen = null; tab.visible = false; };
    worker.state.session = null;
    tab.visible = true;
    connection.shown();
    await settle();
    expect(worker.opens).toHaveLength(2);
    expect(worker.visible.at(-1)).toBe(false);
  });

  it('finds out as soon as it is shown that its session ended', async () => {
    const { worker, connection, tab } = await connect();
    tab.visible = false;
    worker.state.session = null;
    tab.visible = true;
    connection.shown();
    await settle();
    expect(worker.opens).toHaveLength(2);
  });

  it('does not reconnect while hidden, but as soon as it is shown', async () => {
    const { worker, connection, tab, delivered } = await connect();
    tab.visible = false;
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(worker.opens).toHaveLength(1);
    // What the app asks for meanwhile is kept, and an action refused.
    connection.send({ type: 'getStats' });
    tab.visible = true;
    connection.shown();
    await settle();
    expect(worker.opens).toHaveLength(2);
    expect(worker.types()).toEqual(['getStats']);
    expect(delivered).toEqual([]);
  });

  it('tells the worker of a new theme, also one that changed while opening', async () => {
    const { worker, connection, tab } = await connect();
    tab.theme = 'light';
    connection.themeChanged();
    connection.themeChanged();
    await settle();
    expect(worker.themes).toEqual(['light']);

    worker.state.onOpen = () => { worker.state.onOpen = null; tab.theme = 'dark'; };
    worker.state.session = null;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.opens[1].theme).toBe('light');
    expect(worker.themes).toEqual(['light', 'dark']);

    worker.state.failTheme = 'timeout';
    tab.theme = 'light';
    connection.themeChanged();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.themes).toEqual(['light', 'dark', 'light']);
  });

  it('shows notices of the current session', async () => {
    const { worker, onNotify } = await connect();
    worker.post('gg.notify', { session: 'other', level: 'info', message: 'no' });
    worker.post('gg.notify', { session: worker.state.session!, level: 'info', message: 'yes' });
    expect(onNotify.mock.calls).toEqual([['info', 'yes']]);
  });
});
