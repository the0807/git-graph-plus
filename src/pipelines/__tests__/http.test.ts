import { Agent, createServer, globalAgent, type IncomingHttpHeaders, type RequestListener, type Server } from 'http';
import type { AddressInfo } from 'net';
import { gzipSync } from 'zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConditionalRequest, ForgeError, requestText, type RequestOptions } from '../http';

const TOKEN = 'secret-token';
const GET: RequestOptions = { method: 'GET', auth: { Authorization: `Bearer ${TOKEN}` }, maxBytes: 1000 };

let servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.map(s => new Promise(done => { s.closeAllConnections(); s.close(done); })));
  servers = [];
});

async function serve(answer: RequestListener): Promise<{ url: string; seen: IncomingHttpHeaders[] }> {
  const seen: IncomingHttpHeaders[] = [];
  const server = createServer((req, res) => { seen.push(req.headers); answer(req, res); });
  servers.push(server);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}
const failure = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(ForgeError);
  return err as ForgeError;
};

describe('requestText', () => {
  it('sends the login and a JSON body, and unpacks gzip', async () => {
    let body = '';
    const { url, seen } = await serve((req, res) => {
      req.on('data', d => { body += d; }).on('end', () => { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(gzipSync('안녕')); });
    });
    expect(await requestText(url, { ...GET, method: 'POST', body: { ref: 'main' } })).toBe('안녕');
    expect(seen[0]).toMatchObject({ authorization: `Bearer ${TOKEN}`, 'accept-encoding': 'gzip', 'content-type': 'application/json' });
    expect(JSON.parse(body)).toEqual({ ref: 'main' });
  });

  it('leaves the login behind on a redirect to another origin only', async () => {
    const other = await serve((_, res) => res.end('log'));
    const own = await serve((req, res) => {
      if (req.url === '/same') res.writeHead(302, { location: '/end' }).end();
      else if (req.url === '/other') res.writeHead(302, { location: other.url }).end();
      else res.end('end');
    });
    for (const auth of [{ Authorization: 'Bearer x' }, { 'PRIVATE-TOKEN': 'x' }]) {
      expect(await requestText(`${own.url}/other`, { ...GET, auth })).toBe('log');
      const sent = other.seen.pop()!;
      expect(sent.authorization).toBeUndefined();
      expect(sent['private-token']).toBeUndefined();
    }
    expect(await requestText(`${own.url}/same`, GET)).toBe('end');
    expect(own.seen.at(-1)?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('gives up on endless redirects', async () => {
    const { url, seen } = await serve((_, res) => res.writeHead(302, { location: '/' }).end());
    expect((await failure(requestText(url, GET))).kind).toBe('failed');
    expect(seen).toHaveLength(4);
  });

  it('never sends a login over plain http to another computer', async () => {
    const err = await failure(requestText('http://gitlab.invalid/api/v4', GET));
    expect(err.kind).toBe('unauthorized');
  });

  it('says what went wrong, without the login', async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const cases: [number, Record<string, string>, string][] = [
      [401, {}, 'unauthorized'], [403, {}, 'forbidden'], [404, {}, 'not-found'], [410, {}, 'expired'], [409, {}, 'conflict'], [500, {}, 'failed'],
      [429, {}, 'rate-limited'], [403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }, 'rate-limited'], [403, { 'retry-after': '60' }, 'rate-limited'],
    ];
    for (const [status, headers, kind] of cases) {
      const { url } = await serve((_, res) => res.writeHead(status, headers).end(TOKEN));
      const err = await failure(requestText(url, GET));
      expect(err.kind, `${status}`).toBe(kind);
      expect(err.message).not.toContain(TOKEN);
      if (headers['x-ratelimit-reset']) expect(err.resetAt).toBe(reset * 1000);
      if (headers['retry-after']) expect(err.resetAt! - Date.now()).toBeGreaterThan(50_000);
    }
  });

  it('is offline when nobody answers, or too late', async () => {
    const { url } = await serve(() => { /* never answers */ });
    expect((await failure(requestText(url, { ...GET, timeoutMs: 50 }))).kind).toBe('offline');
    expect((await failure(requestText('http://127.0.0.1:1', GET))).kind).toBe('offline');
  });

  it('refuses a body over the limit, or keeps its end', async () => {
    const { url } = await serve((_, res) => res.end(`${'a'.repeat(5000)}end`));
    expect((await failure(requestText(url, GET))).kind).toBe('failed');
    const tail = await requestText(url, { ...GET, keepEnd: true });
    expect(tail).toHaveLength(1000);
    expect(tail.endsWith('aend')).toBe(true);
  });
});

// VS Code gives a request its connection only once it knows the proxy, which
// it may never find out.
describe('a request that is never given a connection', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  const stuck = () => vi.spyOn(globalAgent as unknown as { addRequest: () => void }, 'addRequest').mockImplementation(() => {});
  const fresh = async () => { vi.resetModules(); return (await import('../http')).requestText; };

  it('is sent without the editor, once, and so are the next ones', async () => {
    const held = stuck();
    const request = await fresh();
    const { url, seen } = await serve((_, res) => res.end('ok'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answer = request(url, { ...GET, method: 'POST', body: { ref: 'main' } });
    await vi.advanceTimersByTimeAsync(299);
    expect(seen).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(await answer).toBe('ok');
    expect(await request(url, GET)).toBe('ok');
    expect(seen).toHaveLength(2);
    expect(seen[0].authorization).toBe(`Bearer ${TOKEN}`);
    expect(held).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('goes on waiting for the editor where there is no direct way, as behind a proxy', async () => {
    type Adds = { addRequest(req: { destroy(err: Error): void }, ...rest: unknown[]): void };
    const add = (Agent.prototype as unknown as Adds).addRequest;
    let give = () => {};
    vi.spyOn(globalAgent as unknown as Adds, 'addRequest').mockImplementation((...args) => { give = () => add.apply(globalAgent as unknown as Adds, args); });
    const direct = vi.spyOn(Agent.prototype as unknown as Adds, 'addRequest').mockImplementation(req => { req.destroy(new Error('no way')); });
    const request = await fresh();
    const { url, seen } = await serve((_, res) => res.end('ok'));
    const answer = request(url, { ...GET, method: 'POST', body: { ref: 'main' } });
    await vi.waitFor(() => expect(direct).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 20));
    give();
    expect(await answer).toBe('ok');
    expect(seen).toHaveLength(1);
  });

  it('takes the first to connect, and sends nothing twice', async () => {
    type Adds = { addRequest(...args: unknown[]): void };
    const add = (Agent.prototype as unknown as Adds).addRequest;
    const late: Array<() => void> = [];
    vi.spyOn(globalAgent as unknown as Adds, 'addRequest').mockImplementation((...args) => { late.push(() => add.apply(globalAgent, args)); });
    const request = await fresh();
    const { url, seen } = await serve((_, res) => setTimeout(() => res.end('ok'), 50));
    const answer = request(url, { ...GET, method: 'POST', body: { ref: 'main' } });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    // Now the editor gives its connection too.
    late[0]();
    expect(await answer).toBe('ok');
    expect(seen).toHaveLength(1);
  });

  it('leaves one alone that has its connection and only waits for the answer', async () => {
    const request = await fresh();
    let answerNow = () => {};
    const asked = new Promise<void>(resolve => { answerNow = resolve; });
    let answer = () => {};
    const { url, seen } = await serve((_, res) => { answer = () => res.end('late'); answerNow(); });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const text = request(url, GET);
    await asked;
    await vi.advanceTimersByTimeAsync(10_000);
    answer();
    expect(await text).toBe('late');
    expect(seen).toHaveLength(1);
  });
});

describe('createConditionalRequest', () => {
  it('uses the last body while the server says it is unchanged', async () => {
    const { url, seen } = await serve((req, res) => {
      if (req.headers['if-none-match'] === '"1"') res.writeHead(304).end();
      else res.writeHead(200, { etag: '"1"' }).end('list');
    });
    const request = createConditionalRequest();
    expect([await request(url, GET), await request(url, GET)]).toEqual(['list', 'list']);
    await request(url, { ...GET, auth: null });
    await request(url, { ...GET, method: 'POST' });
    expect(seen.map(h => h['if-none-match'])).toEqual([undefined, '"1"', undefined, undefined]);
  });
});
