/** Ask once scrolling pauses this long, for what is on screen then. */
const PAUSE_MS = 300;
/** The host takes no more at once. */
const MAX_ASKED = 100;

/** Collects what the graph's rows want to know of the host as they come into
 *  view, and asks for each thing once. */
export class AskInView {
  private readonly asked = new Set<string>();
  private readonly queue = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** After a failure the next one is likely to fail too. */
  private stopped = false;
  /** Changes when rows are to ask again. */
  round = $state(0);

  constructor(private readonly send: (keys: string[]) => void) {}

  /** Ask for it, unless that was done. Returns how to say that its row is gone. */
  want(key: string): () => void {
    if (this.stopped || this.asked.has(key)) return () => {};
    this.queue.add(key);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask(), PAUSE_MS);
    return () => { this.queue.delete(key); };
  }

  private ask(): void {
    const keys = [...this.queue];
    this.queue.clear();
    for (const key of keys) this.asked.add(key);
    for (let from = 0; from < keys.length; from += MAX_ASKED) this.send(keys.slice(from, from + MAX_ASKED));
  }

  /** Ask for nothing more until `again` or `clear`. */
  stop(): void {
    this.stopped = true;
  }

  /** Let rows ask again for what was asked and is `outdated`. */
  again(outdated: (key: string) => boolean): void {
    this.stopped = false;
    for (const key of this.asked) if (outdated(key)) this.asked.delete(key);
    this.round++;
  }

  clear(): void {
    clearTimeout(this.timer);
    this.queue.clear();
    this.asked.clear();
    this.stopped = false;
    this.round++;
  }
}
