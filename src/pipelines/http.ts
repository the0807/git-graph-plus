import * as http from 'http';
import * as https from 'https';
import { urlToHttpOptions } from 'url';
import { createGunzip } from 'zlib';
import { logWarning } from '../utils/log';
import type { ForgeErrorKind } from './types';

/** Why a forge didn't do what it was asked. Its message never has the login. */
export class ForgeError extends Error {
  constructor(readonly kind: ForgeErrorKind, message: string, readonly resetAt?: number) {
    super(message);
    this.name = 'ForgeError';
  }
}

export type AuthHeader = { Authorization: string } | { 'PRIVATE-TOKEN': string } | null;

export interface RequestOptions {
  method: 'GET' | 'POST';
  auth: AuthHeader;
  body?: Record<string, string>;
  /** Of the unpacked body. */
  maxBytes: number;
  /** Keep the end of a body over `maxBytes` (a log) instead of refusing it. */
  keepEnd?: boolean;
  timeoutMs?: number;
}

const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

const LOOPBACK: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Plain http would show the login to the network. */
function isPrivate(url: URL): boolean {
  return url.protocol === 'https:' || LOOPBACK.has(url.hostname);
}

const STATUS_KINDS: Readonly<Record<number, ForgeErrorKind>> = {
  401: 'unauthorized', 403: 'forbidden', 404: 'not-found', 410: 'expired', 409: 'conflict', 429: 'rate-limited',
};

/** The error of a response's status. Also for headers another program printed. */
export function statusError(status: number, headers: http.IncomingHttpHeaders, host: string): ForgeError {
  const retryAfter = Number(headers['retry-after']);
  // GitHub refuses with 403, not 429, once the requests of an hour are used up.
  const limited = status === 429 || (status === 403 && (headers['x-ratelimit-remaining'] === '0' || retryAfter > 0));
  const message = `HTTP ${status} (${host})`;
  if (!limited) return new ForgeError(STATUS_KINDS[status] ?? 'failed', message);
  const reset = Number(headers['x-ratelimit-reset'] ?? headers['ratelimit-reset']);
  const resetAt = retryAfter > 0 ? Date.now() + retryAfter * 1000 : reset > 0 ? reset * 1000 : undefined;
  return new ForgeError('rate-limited', message, resetAt);
}

interface Response {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
}

/** VS Code gives an extension's request its connection only once it knows the
 *  proxy and certificates, and waits for those without a limit. After this long
 *  a direct one is tried beside it. */
const NO_SOCKET_MS = 300;
/** How long the next requests don't wait for that again. */
const DIRECT_MS = 10 * 60_000;
let directUntil = 0;

/** `direct`: past VS Code, which replaces only the modules' `request` and `get`. */
function connect(url: URL, options: http.RequestOptions, direct: boolean): http.ClientRequest {
  const secure = url.protocol === 'https:';
  if (!direct) return (secure ? https : http).request(url, options);
  const agent = secure ? new https.Agent() : new http.Agent();
  // Its types know only a URL, not what `request` passes on to it.
  return new http.ClientRequest({ ...urlToHttpOptions(url), ...options, agent } as unknown as URL);
}

function exchange(url: URL, options: RequestOptions, headers: Record<string, string>, timeoutMs: number): Promise<Response> {
  return new Promise((resolve, reject) => {
    const body = options.body && JSON.stringify(options.body);
    const requestOptions = {
      method: options.method,
      headers: {
        'User-Agent': 'git-graph-plus',
        'Accept-Encoding': 'gzip',
        ...(body !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)) } : {}),
        ...headers,
      },
    };
    /** Those that may still answer: of two, the first with a connection. */
    let open: http.ClientRequest[] = [];
    let held: ReturnType<typeof setTimeout> | undefined;
    const fail = (err: ForgeError) => {
      clearTimeout(deadline);
      clearTimeout(held);
      reject(err);
      const all = open;
      open = [];
      for (const req of all) req.destroy();
    };
    const offline = () => fail(new ForgeError('offline', `No answer (${url.host})`));
    // For the whole exchange: req.setTimeout starts only with a connection.
    const deadline = setTimeout(offline, timeoutMs);
    const answered = (res: http.IncomingMessage) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const packed = res.headers['content-encoding'] === 'gzip';
      const stream = packed ? res.pipe(createGunzip()) : res;
      res.on('error', offline);
      res.on('aborted', offline);
      if (packed) stream.on('error', () => fail(new ForgeError('failed', `Unreadable answer (${url.host})`)));
      stream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size <= options.maxBytes) return;
        if (!options.keepEnd) {
          fail(new ForgeError('failed', `Answer too large (${url.host})`));
          return;
        }
        while (size - chunks[0].length >= options.maxBytes) size -= chunks.shift()!.length;
      });
      stream.on('end', () => {
        clearTimeout(deadline);
        const all = Buffer.concat(chunks);
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text: all.subarray(Math.max(0, all.length - options.maxBytes)).toString('utf8') });
      });
    };
    /** Drop the others: without a connection, nothing of them was sent. */
    const connected = (req: http.ClientRequest) => {
      clearTimeout(held);
      const others = open.filter(other => other !== req);
      open = [req];
      for (const other of others) other.destroy();
    };
    const start = (direct: boolean) => {
      const req = connect(url, requestOptions, direct);
      open.push(req);
      req.on('error', () => {
        if (!open.includes(req)) return;
        open = open.filter(other => other !== req);
        // Behind a proxy a direct one fails: the editor may still find the way.
        if (open.length === 0) offline();
      });
      req.on('response', res => {
        if (direct) directUntil = Date.now() + DIRECT_MS;
        answered(res);
      });
      req.on('socket', socket => {
        if (!open.includes(req)) return;
        if (!direct || !socket.connecting) connected(req);
        else socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => { if (open.includes(req)) connected(req); });
      });
      if (!direct) {
        held = setTimeout(() => {
          logWarning(`no connection to ${url.host} from the editor yet, which may be looking for a proxy: trying directly too`);
          start(true);
        }, NO_SOCKET_MS);
      }
      req.end(body);
    };
    start(Date.now() < directUntil);
  });
}

async function send(start: string, options: RequestOptions, extra: Record<string, string> = {}): Promise<Response> {
  let url = new URL(start);
  const { origin } = url;
  if (options.auth && !isPrivate(url)) throw new ForgeError('unauthorized', `Not sending a login over http (${url.host})`);
  const until = Date.now() + (options.timeoutMs ?? TIMEOUT_MS);
  for (let redirects = 0; ; redirects++) {
    // A log is on another host (its own signed URL): the login stays here.
    const own = url.origin === origin;
    const response = await exchange(url, options, { ...extra, ...(own ? options.auth : null) }, Math.max(1, until - Date.now()));
    const { status, headers } = response;
    if (status < 300 || status === 304) return response;
    if (status >= 400 || !headers.location) throw statusError(status, headers, url.host);
    const next = new URL(headers.location, url);
    const downgraded = url.protocol === 'https:' && next.protocol !== 'https:';
    if (redirects === MAX_REDIRECTS || options.method !== 'GET' || downgraded) throw new ForgeError('failed', `Redirected (${url.host})`);
    url = next;
  }
}

/** Send a request and give the response's body, or reject with a ForgeError. */
export async function requestText(url: string, options: RequestOptions): Promise<string> {
  return (await send(url, options)).text;
}

/** Bodies kept to answer "unchanged" with; a list of runs can take over 1 MB. */
const MAX_KEPT = 8;

/**
 * requestText that remembers what it got: a GET sent again asks only for a
 * change (ETag), which costs next to nothing and doesn't count against
 * GitHub's rate limit. One per connection.
 */
export function createConditionalRequest(): typeof requestText {
  const kept = new Map<string, { etag: string; text: string }>();
  return async (url, options) => {
    if (options.method !== 'GET' || options.keepEnd) return requestText(url, options);
    // By login too: another account may see something else.
    const key = JSON.stringify([url, options.auth]);
    const last = kept.get(key);
    const { status, headers, text } = await send(url, options, last ? { 'If-None-Match': last.etag } : {});
    kept.delete(key);
    const now = status === 304 && last ? last : { etag: headers.etag ?? '', text };
    if (now.etag) kept.set(key, now);
    for (const oldest of kept.keys()) {
      if (kept.size <= MAX_KEPT) break;
      kept.delete(oldest);
    }
    return now.text;
  };
}
