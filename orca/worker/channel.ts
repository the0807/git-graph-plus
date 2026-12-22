import { gzipSync } from 'zlib';
import { splitText, type Chunk } from './protocol';

/** Messages up to this many bytes are sent as they are. */
const PLAIN_MAX_BYTES = 60_000;
/** Base64 characters per post, leaving room for the rest of the chunk in 256 KiB. */
const POST_CHUNK_CHARS = 250_000;
/** Orca drops posts past 200 in 10 seconds; notices share that budget. */
const POST_LIMIT = { count: 180, windowMs: 10_000 };

/** Posts chunks in order, holding them back when Orca's rate limit is near.
 *  The limit is the plugin's, so every session shares one queue. */
export class PostQueue {
  private waiting: Chunk[] = [];
  /** When each of the latest posts was made, oldest first. */
  private readonly times: number[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly post: (chunk: Chunk) => void, private readonly limit = POST_LIMIT) {}

  push(chunk: Chunk): void {
    this.waiting.push(chunk);
    if (!this.timer) this.flush();
  }

  /** Forget what a closed session still had to send. */
  drop(session: string): void {
    this.waiting = this.waiting.filter(chunk => chunk.session !== session);
  }

  private flush(): void {
    this.timer = null;
    const now = Date.now();
    while (this.times.length && now - this.times[0] >= this.limit.windowMs) this.times.shift();
    const batch = this.waiting.splice(0, this.limit.count - this.times.length);
    for (const chunk of batch) {
      this.times.push(now);
      this.post(chunk);
    }
    if (this.waiting.length) this.timer = setTimeout(() => this.flush(), this.times[0] + this.limit.windowMs - now);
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
