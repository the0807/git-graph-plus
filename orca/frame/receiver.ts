import { ChunkAssembler, type Chunk } from '../worker/protocol';

async function gunzip(base64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

/** Turns one session's chunks back into messages, in the order they were sent. */
export class FrameReceiver {
  private readonly assembler: ChunkAssembler;
  /** Unpacking is asynchronous: each message waits for the one before it. */
  private last: Promise<void> = Promise.resolve();
  private failed = false;
  private unpackFailed = false;

  constructor(private readonly deliver: (message: unknown) => void, private readonly onGap: () => void) {
    this.assembler = new ChunkAssembler(() => this.fail());
  }

  /** The last message that arrived whole. */
  get received(): number {
    return this.assembler.received;
  }

  receive(chunk: Chunk): void {
    const whole = this.assembler.add(chunk);
    if (!whole) return;
    const json = whole.gzip ? gunzip(whole.text) : Promise.resolve(whole.text);
    // Handled below, but only once the messages before it are done.
    json.catch(() => {});
    this.last = this.last
      .then(async () => {
        const text = await json;
        // Not after a message that could not be unpacked.
        if (!this.unpackFailed) this.deliver(JSON.parse(text));
      })
      .catch(() => {
        this.unpackFailed = true;
        this.fail();
      });
  }

  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.onGap();
  }
}
