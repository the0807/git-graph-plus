import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as https from 'https';
import { localAvatar } from './local-avatar';
import { createLimiter } from '../utils/map-limit';

/** Fetches the raw bytes for an avatar URL. Resolves to `'missing'` when the
 *  server says there is no avatar (404), and to null on any other failure so
 *  the cache can degrade gracefully (the webview falls back to no avatar).
 *  Injected in tests so they never touch the network. */
export type AvatarFetcher = (url: string) => Promise<{ data: Buffer; contentType: string } | 'missing' | null>;

const MAX_MEMORY_ENTRIES = 500;
const FETCH_TIMEOUT_MS = 10000;
const MAX_AVATAR_BYTES = 256 * 1024; // avatars are tiny; cap to avoid abuse
// Downloads in flight at once. Scrolling past many authors asks for every
// avatar on screen; without a cap each one opened its own connection (#38).
const MAX_CONCURRENT_FETCHES = 6;
// Cap the on-disk cache so it can't grow without bound across many repos and
// contributors over time. ~1000 tiny files is a few MB at most.
const DEFAULT_MAX_DISK_ENTRIES = 1000;
// How long a cached avatar is served before we re-fetch, so a contributor's
// updated Gravatar propagates within a day. Re-fetching at most once per avatar
// per day is nowhere near the per-render hammering we set out to eliminate.
const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
// Every avatar is fetched once at this size and scaled down by CSS. The largest
// slot is ~42px (commit details), so 96px stays sharp on 2x (HiDPI) screens,
// and one image per person replaces a download per display size.
export const AVATAR_SIZE = 96;

// Suffix of every on-disk cache file. Bump it whenever what gets cached
// changes, so files written by an older version are ignored and pruned rather
// than served for another TTL (v2: Gravatar's d=retro image replaced by the
// generated avatar for people without a Gravatar).
const DISK_SUFFIX = `-${AVATAR_SIZE}-v2`;

// What goes on disk for someone with no avatar on the server: only that fact.
// The generated avatar is drawn again on every read, so a new design of it
// shows up at once instead of after the TTL, without a DISK_SUFFIX bump that
// would also throw away every real Gravatar.
const MISSING_MARKER = 'missing';

/** The data URI for a disk cache entry. Older versions stored the generated
 *  SVG itself; Gravatar and GitHub never serve SVG, so any SVG entry is read
 *  as the missing marker and redrawn in the current design. */
function fromDisk(content: string, normEmail: string): string {
  return content === MISSING_MARKER || content.startsWith('data:image/svg+xml')
    ? localAvatar(normEmail, AVATAR_SIZE)
    : content;
}

// GitHub's private-email addresses (`12345+name@users.noreply.github.com`, or
// the older `name@users.noreply.github.com`) never have a Gravatar; GitHub
// serves the account's real avatar for them.
const GITHUB_NOREPLY = /^(?:(\d+)\+)?([^@]+)@users\.noreply\.github\.com$/;

/** Where to fetch the avatar for a normalized email. */
export function avatarUrl(normEmail: string): string {
  const gh = GITHUB_NOREPLY.exec(normEmail);
  if (gh) {
    const [, id, login] = gh;
    return id
      ? `https://avatars.githubusercontent.com/u/${id}?s=${AVATAR_SIZE}&v=4`
      : `https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=${AVATAR_SIZE}&v=4`;
  }
  // d=404: people without a Gravatar get the same locally generated avatar
  // as `gitGraphPlus.avatars: "local"`, not Gravatar's own default image.
  return `https://www.gravatar.com/avatar/${md5(normEmail)}?s=${AVATAR_SIZE}&d=404`;
}

function md5(input: string): string {
  return createHash('md5').update(input).digest('hex');
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Caches Gravatar avatars in the extension host (memory + disk) and serves
 *  them to the webview as base64 data URIs. This keeps the webview renderer
 *  from opening a fresh connection to gravatar.com on every render/scroll/
 *  window — the root cause of the socket exhaustion in issue #38. */
export class AvatarCache {
  private memory = new Map<string, string>(); // key -> data URI
  private inflight = new Map<string, Promise<string>>();
  private fetchSlot = createLimiter(MAX_CONCURRENT_FETCHES);
  private maxDiskEntries: number;
  private ttlMs: number;

  constructor(
    private cacheDir: string | null = null,
    private fetcher: AvatarFetcher = defaultFetcher,
    opts?: { maxDiskEntries?: number; ttlMs?: number },
  ) {
    this.maxDiskEntries = opts?.maxDiskEntries ?? DEFAULT_MAX_DISK_ENTRIES;
    this.ttlMs = opts?.ttlMs ?? DEFAULT_TTL_MS;
  }

  /** A data URI for the avatar: the fetched or cached one, else the generated one. */
  async get(email: string): Promise<string> {
    const norm = normalizeEmail(email);
    const key = norm;

    const mem = this.memory.get(key);
    if (mem !== undefined) {
      // LRU: refresh recency.
      this.memory.delete(key);
      this.memory.set(key, mem);
      return mem;
    }

    const existing = this.inflight.get(key);
    if (existing) return existing;

    const promise = this.load(key, norm).finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }

  private async load(key: string, normEmail: string): Promise<string> {
    const hash = md5(normEmail);
    const diskFile = this.cacheDir ? path.join(this.cacheDir, `${hash}${DISK_SUFFIX}`) : null;

    // Disk hit. Serve it if still within the TTL; otherwise keep it as a
    // fallback and try to refresh from the network below.
    let staleDataUri: string | null = null;
    if (diskFile) {
      try {
        const stat = await fs.stat(diskFile);
        const dataUri = fromDisk(await fs.readFile(diskFile, 'utf8'), normEmail);
        if (Date.now() - stat.mtimeMs <= this.ttlMs) {
          this.remember(key, dataUri);
          return dataUri;
        }
        staleDataUri = dataUri;
      } catch {
        // disk miss — fall through to network
      }
    }

    const res = await this.fetchSlot(() => this.fetcher(avatarUrl(normEmail)));
    if (!res) {
      // Refresh failed (e.g. offline). Fall back to the stale copy if we have
      // one so the avatar doesn't disappear; cache it for the session so we
      // don't retry on every render.
      if (staleDataUri !== null) {
        this.remember(key, staleDataUri);
        return staleDataUri;
      }
      // Nothing cached: show the generated avatar, as for someone without a
      // Gravatar, rather than a blank. Not remembered, so a later panel
      // (back online) asks the server again.
      return localAvatar(normEmail, AVATAR_SIZE);
    }

    // No avatar on the server: use the generated one. The marker goes to disk
    // like a fetched avatar, so the server is asked again only once the TTL
    // runs out (someone who signs up for Gravatar shows up within a day).
    const onDisk = res === 'missing'
      ? MISSING_MARKER
      : `data:${res.contentType || 'image/png'};base64,${res.data.toString('base64')}`;
    const dataUri = fromDisk(onDisk, normEmail);
    this.remember(key, dataUri);

    if (diskFile && this.cacheDir) {
      try {
        await fs.mkdir(this.cacheDir, { recursive: true });
        await fs.writeFile(diskFile, onDisk, 'utf8');
        await this.requestPrune();
      } catch {
        // best-effort disk cache; ignore write failures
      }
    }

    return dataUri;
  }

  private pruneRunning: Promise<void> | null = null;
  private pruneQueued: Promise<void> | null = null;

  /** Runs {@link pruneDisk}, coalescing bursts: opening a repo with a hundred
   *  new authors writes a hundred files at once, and pruning after each one
   *  meant a hundred directory listings (plus up to a thousand stats each).
   *  While a prune runs, every new request shares one follow-up prune, which
   *  still sees the files written meanwhile. */
  private requestPrune(): Promise<void> {
    if (!this.pruneRunning) {
      this.pruneRunning = this.pruneDisk().finally(() => { this.pruneRunning = null; });
      return this.pruneRunning;
    }
    this.pruneQueued ??= this.pruneRunning.then(() => {
      this.pruneQueued = null;
      return this.requestPrune();
    });
    return this.pruneQueued;
  }

  /** Removes files left by older versions (another suffix), then evicts the
   *  least-recently-used (by mtime) files once the directory exceeds the cap,
   *  so the on-disk cache stays bounded. Best-effort and tolerant of
   *  concurrent writers. */
  private async pruneDisk(): Promise<void> {
    if (!this.cacheDir) return;
    const dir = this.cacheDir;
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch {
      return;
    }
    const remove = (name: string) =>
      fs.rm(path.join(dir, name), { force: true }).catch(() => { /* best-effort */ });

    const legacy = names.filter((name) => !name.endsWith(DISK_SUFFIX));
    await Promise.all(legacy.map(remove));
    names = names.filter((name) => name.endsWith(DISK_SUFFIX));
    if (names.length <= this.maxDiskEntries) return;

    const stats = await Promise.all(
      names.map(async (name) => {
        try {
          const s = await fs.stat(path.join(dir, name));
          return { name, mtime: s.mtimeMs };
        } catch {
          return null;
        }
      }),
    );
    const sortable = stats.filter((s): s is { name: string; mtime: number } => s !== null);
    sortable.sort((a, b) => a.mtime - b.mtime); // oldest first

    const toRemove = sortable.slice(0, sortable.length - this.maxDiskEntries);
    await Promise.all(toRemove.map((s) => remove(s.name)));
  }

  private remember(key: string, dataUri: string): void {
    this.memory.set(key, dataUri);
    if (this.memory.size > MAX_MEMORY_ENTRIES) {
      const oldest = this.memory.keys().next().value;
      if (oldest !== undefined) this.memory.delete(oldest);
    }
  }
}

/** Default fetcher backed by Node's https. Resolves to null on any error,
 *  non-200 status, timeout, or oversized response. */
const defaultFetcher: AvatarFetcher = (url) =>
  new Promise((resolve) => {
    let settled = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const done = (value: { data: Buffer; contentType: string } | 'missing' | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(value);
    };

    const req = https.get(url, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        done(res.statusCode === 404 ? 'missing' : null);
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      res.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_AVATAR_BYTES) {
          req.destroy();
          done(null);
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        done({
          data: Buffer.concat(chunks),
          contentType: res.headers['content-type'] || 'image/png',
        });
      });
      res.on('error', () => done(null));
    });

    // A deadline for the whole fetch, not req.setTimeout: that one starts only
    // once a socket is assigned, and a request VS Code's proxy resolution never
    // hands a socket hung forever. It held a download slot each, so a few of
    // them blocked every avatar, the generated fallbacks too.
    // Nothing to time once the response callback has already settled it.
    if (!settled) {
      deadline = setTimeout(() => {
        req.destroy();
        done(null);
      }, FETCH_TIMEOUT_MS);
    }
    req.on('error', () => done(null));
  });
