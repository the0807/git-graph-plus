import { gunzipSync } from 'zlib';
import { LogReceiver, type SentMessage } from '../../../src/utils/log-transfer';
import type { JsonValue, OrcaWorkerApi, OrcaWorkspace, PanelRequestContext, WorkspaceList } from '../orca-api';
import { ChunkAssembler, type Chunk, type Events, type Requests } from '../protocol';

type Message = { type: string; payload?: Record<string, unknown> };

function countObjects(value: unknown): number {
  let count = 0;
  const stack = [value];
  while (stack.length) {
    const next = stack.pop();
    if (next && typeof next === 'object') {
      count++;
      stack.push(...Object.values(next));
    }
  }
  return count;
}

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value ?? null));

const refuse = async () => { throw new Error('storage file exists but could not be read; refusing to overwrite it'); };

/** An Orca that notes every message over its documented limits.
 *  @param stored Null: in a file that is damaged. */
export function fakeOrca(workspaces: OrcaWorkspace[] = [], stored: Record<string, JsonValue> | null = {}, initialSettings: Record<string, JsonValue> = {}) {
  const handlers = new Map<string, (input: unknown, context: PanelRequestContext) => unknown>();
  const commands = new Map<string, () => unknown>();
  const storage = new Map(Object.entries(stored ?? {}));
  // An automatic fetch would come in between; its own test turns it on.
  const settings = new Map<string, JsonValue>(Object.entries({ autoFetch: 'false', ...initialSettings }));
  const settingListeners: Array<(change: { key: string }) => unknown> = [];
  const violations: string[] = [];
  const calls: Array<[string, unknown]> = [];
  const logs: string[] = [];
  const posts: Array<{ panel: string | undefined; event: string; payload: unknown }> = [];
  const times: number[] = [];
  const closed = new Set<string>();
  const state = { workspaces, focused: workspaces[0]?.id as string | undefined, skippedHosts: undefined as WorkspaceList['skippedHosts'] };

  const api: OrcaWorkerApi = {
    api: { minor: 10 },
    commands: { register: (id, handler) => { commands.set(id, handler); } },
    host: {
      call: async (method: string, params?: unknown) => {
        calls.push([method, params]);
        if (method === 'workspace.readContext') return (state.focused ? { workspaceId: state.focused } : null) as never;
        if (method === 'workspace.list') return { workspaces: state.workspaces, skippedHosts: state.skippedHosts } as never;
        return {} as never;
      },
    },
    panels: {
      handle: (name, handler) => { handlers.set(name, handler); },
      post: (event, payload, options) => {
        const now = Date.now();
        while (times.length && now - times[0] >= 10_000) times.shift();
        times.push(now);
        if (times.length > 200) violations.push('more than 200 posts in 10 seconds');
        if (bytes(payload) > 256 * 1024) violations.push(`${event}: post over 256 KiB`);
        if (countObjects(payload) > 10_000) violations.push(`${event}: post over 10,000 objects`);
        posts.push({ panel: options?.panel, event, payload });
        if (event === 'gg.msg') answerPresent(options?.panel, payload as Events['gg.msg']);
      },
    },
    storage: stored === null ? { get: refuse, set: refuse, delete: refuse, keys: refuse } : {
      get: async key => storage.get(key) ?? null,
      set: async (key, value) => { storage.set(key, value); },
      delete: async key => { storage.delete(key); },
      keys: async () => [...storage.keys()],
    },
    settings: {
      get: async () => Object.fromEntries(settings),
      set: async (key, value) => { settings.set(key, value); },
      onDidChange: listener => { settingListeners.push(listener); },
    },
    log: message => { logs.push(message); },
  };

  async function request<K extends keyof Requests>(panel: string, name: K, input: Requests[K]['input']): Promise<Requests[K]['output']> {
    if (bytes(input) > 64 * 1024) violations.push(`${name}: request over 64 KiB`);
    const output = await handlers.get(name)!(JSON.parse(JSON.stringify(input)), { panel: { id: panel } });
    if (bytes(output) > 1024 * 1024) violations.push(`${name}: answer over 1 MiB`);
    return output as Requests[K]['output'];
  }

  /** The person closes the tab or panel, which Orca tells nobody. */
  const close = (panel: string) => { closed.add(panel); };

  /** An open tab says at once that it is there. */
  function answerPresent(panel: string | undefined, { chunks }: Events['gg.msg']): void {
    if (panel === undefined || closed.has(panel)) return;
    for (const { session, part, total, gzip } of chunks) {
      if (total !== 1 || gzip) continue;
      const message = JSON.parse(part) as { type: string; id: number; task?: { kind: string } };
      if (message.type === 'gg.task' && message.task?.kind === 'present') void request(panel, 'gg.answer', { session, id: message.id, answer: 'done' });
    }
  }

  const eventsOf = <K extends keyof Events>(event: K, panel?: string) =>
    posts.filter(p => p.event === event && (panel === undefined || p.panel === panel)).map(p => p.payload as Events[K]);

  /** The messages a session's tab has received whole. */
  function messages(session: string): Message[] {
    const out: Message[] = [];
    const logs = new LogReceiver();
    const assembler = new ChunkAssembler(() => { throw new Error('a post was lost'); });
    for (const chunk of eventsOf('gg.msg').flatMap(post => post.chunks)) {
      if (chunk.session !== session) continue;
      const whole = assembler.add(chunk);
      if (whole) out.push(logs.unpack(JSON.parse(whole.gzip ? gunzipSync(Buffer.from(whole.text, 'base64')).toString() : whole.text) as SentMessage) as Message);
    }
    return out;
  }

  /** The person changes a setting in Orca. Resolves when it has been read. */
  async function changeSetting(key: string, value: JsonValue): Promise<void> {
    settings.set(key, value);
    await Promise.all(settingListeners.map(listener => listener({ key })));
  }

  const seqs = new Map<string, number>();
  /** Send a webview message as the tab does. */
  function send(panel: string, session: string, message: unknown): Promise<null> {
    const seq = (seqs.get(session) ?? 0) + 1;
    seqs.set(session, seq);
    const chunk: Chunk = { session, seq, index: 0, total: 1, gzip: false, part: JSON.stringify(message) };
    return request(panel, 'gg.send', chunk);
  }

  return { api, state, storage, settings, changeSetting, violations, calls, logs, commands, request, close, send, messages, eventsOf };
}
