import type { Events, FrameTask, Requests, TaskMessage } from '../worker/protocol';
import { FrameReceiver } from './receiver';

/** `orca.plugin`: this plugin's own worker. */
export interface PluginBridge {
  request<K extends keyof Requests>(name: K, input: Requests[K]['input'], options?: { timeoutMs?: number }): Promise<Requests[K]['output']>;
  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): unknown;
}

/** Finds out within this time that Orca stopped an idle worker. */
export const PING_MS = 20_000;
/** Posts and answers can overtake each other: time for a post to arrive. */
const POST_GRACE_MS = 5_000;
/** The longest Orca allows. */
export const REQUEST_TIMEOUT_MS = 120_000;

export const errorCode = (err: unknown) => (err as { code?: unknown } | null)?.code;
const newSessionId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

export interface SessionHandlers {
  /** A message from the worker, in the order sent. */
  deliver(message: { type: string }): void;
  /** Does what the worker asks and resolves with its answer. Never rejects.
   *  `signal` aborts when the session is over. */
  onTask(task: FrameTask, signal: AbortSignal): Promise<string | null>;
  isVisible(): boolean;
  /** The worker no longer has it, or one of its messages was lost. */
  onOver(): void;
}

/** One session with the worker, from the frame's side. */
export class WorkerSession {
  readonly id = newSessionId();
  private readonly receiver: FrameReceiver;
  private readonly tasks = new AbortController();
  /** What the worker knows; it takes a new session to be in view. */
  private toldVisible = true;

  constructor(private readonly plugin: PluginBridge, private readonly handlers: SessionHandlers) {
    this.receiver = new FrameReceiver(message => this.deliver(message as { type: string }), () => this.over());
  }

  get ended(): boolean { return this.tasks.signal.aborted; }

  receive({ chunks }: Events['gg.msg']): void {
    for (const chunk of chunks) {
      if (chunk.session === this.id) this.receiver.receive(chunk);
    }
  }

  /** The frame has a newer session: nothing more is heard of this one. */
  end(): void {
    this.tasks.abort();
  }

  /** Call when the frame came into view or left it, and once it has opened.
   *  Lost, it is told again with the next check. */
  async syncVisible(): Promise<void> {
    const visible = this.handlers.isVisible();
    if (this.ended || visible === this.toldVisible) return;
    this.toldVisible = visible;
    await this.plugin.request('gg.visible', { session: this.id, visible }).catch(() => { this.toldVisible = !visible; });
  }

  /** Asks the worker whether the session still stands; true when it does. */
  async check(): Promise<boolean> {
    void this.syncVisible();
    const reply = await this.plugin.request('gg.ping', { session: this.id }).catch((err: unknown) => (
      // Too busy to answer in time is not gone.
      errorCode(err) === 'timeout' ? null : { status: 'unknown' as const }
    ));
    if (!reply || this.ended) return false;
    if (reply.status === 'unknown') {
      this.over();
      return false;
    }
    // Nothing after it would show that the last message was dropped.
    setTimeout(() => { if (this.receiver.received < reply.seq) this.over(); }, POST_GRACE_MS);
    return true;
  }

  private over(): void {
    if (!this.ended) this.handlers.onOver();
  }

  private deliver(message: { type: string }): void {
    if (message.type === 'gg.task') void this.runTask(message as TaskMessage);
    else this.handlers.deliver(message);
  }

  private async runTask({ id, task }: TaskMessage): Promise<void> {
    const answer = await this.handlers.onTask(task, this.tasks.signal);
    if (this.ended) return;
    // Lost with the session at worst, which ends the wait in the worker too.
    await this.plugin.request('gg.answer', { session: this.id, id, answer }).catch(() => this.check());
  }
}
