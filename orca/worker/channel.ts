import { gzipSync } from 'zlib';
import { splitText, type Chunk } from './protocol';

/** Messages up to this many bytes are sent as they are. */
const PLAIN_MAX_BYTES = 60_000;
/** Base64 characters per post, leaving room for the rest of the chunk in 256 KiB. */
const POST_CHUNK_CHARS = 250_000;
/** What the chunks of one post may take together. */
const POST_MAX_BYTES = 255_000;
/** Orca drops posts past 200 in 10 seconds; notices share that budget. */
const WINDOW_MS = 10_000;
/** Posts made at once before pacing starts, and then the time between two:
 *  at most 180 in any 10 seconds, with no long silence. */
const BURST = 90;
const SPACING_MS = Math.ceil(WINDOW_MS / BURST) + 1;

/** The chunk's size as JSON. Base64 is not escaped, so it need not be built. */
const postedBytes = (chunk: Chunk) => (chunk.gzip ? chunk.part.length + 200 : Buffer.byteLength(JSON.stringify(chunk)));

/** Posts chunks in order within Orca's rate limit, small ones together. The
 *  limit is the plugin's, so every session shares one queue. */
export class PostQueue {
  private waiting: Array<{ chunk: Chunk; bytes: number }> = [];
  /** When each of the latest posts was made, oldest first. */
  private readonly times: number[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** @param post Gets chunks of one session. */
  constructor(private readonly post: (chunks: Chunk[]) => void) {}

  push(chunk: Chunk): void {
    this.waiting.push({ chunk, bytes: postedBytes(chunk) });
    if (!this.timer) this.flush();
  }

  /** Forget what a closed session still had to send. */
  drop(session: string): void {
    this.waiting = this.waiting.filter(({ chunk }) => chunk.session !== session);
  }

  private flush(): void {
    this.timer = null;
    while (this.waiting.length) {
      const now = Date.now();
      while (this.times.length && now - this.times[0] >= WINDOW_MS) this.times.shift();
      const wait = this.times.length < BURST ? 0 : this.times[this.times.length - 1] + SPACING_MS - now;
      if (wait > 0) {
        this.timer = setTimeout(() => this.flush(), wait);
        return;
      }
      this.times.push(now);
      this.post(this.takePost());
    }
  }

  private takePost(): Chunk[] {
    const { session } = this.waiting[0].chunk;
    let count = 0;
    let bytes = 0;
    for (const next of this.waiting) {
      bytes += next.bytes;
      if (next.chunk.session !== session || (count && bytes > POST_MAX_BYTES)) break;
      count++;
    }
    return this.waiting.splice(0, count).map(({ chunk }) => chunk);
  }
}

/** Sends one session's messages to its graph tab. */
export class WorkerChannel {
  private seq = 0;

  constructor(private readonly session: string, private readonly queue: PostQueue) {}

  send(message: unknown): void {
    const json = JSON.stringify(message);
    const gzip = Buffer.byteLength(json) > PLAIN_MAX_BYTES;
    const parts = gzip ? splitText(gzipSync(json, { level: 4 }).toString('base64'), POST_CHUNK_CHARS) : [json];
    const seq = ++this.seq;
    parts.forEach((part, index) => {
      this.queue.push({ session: this.session, seq, index, total: parts.length, gzip, part });
    });
  }
}
