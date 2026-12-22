import { endsOperating, type Operating } from '../../webview-ui/src/lib/operating';
import type { ExtensionMessage } from '../../src/utils/message-bus';
import { REQUEST_CHUNK_CHARS, splitText, type Events, type NotifyLevel, type OpenRequest, type Requests } from '../worker/protocol';
import { text } from '../worker/strings';
import { FrameReceiver } from './receiver';

/** `orca.plugin`: this plugin's own worker. */
export interface PluginBridge {
  request<K extends keyof Requests>(name: K, input: Requests[K]['input'], options?: { timeoutMs?: number }): Promise<Requests[K]['output']>;
  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): unknown;
}

export interface ConnectionHandlers {
  /** A message for the webview app. */
  deliver(message: unknown): void;
  /** Another tab took over. */
  onClosed(): void;
  onNotify(level: NotifyLevel, message: string): void;
}

type Message = { type: string };

/** Finds out within this time that Orca stopped an idle worker. */
const PING_MS = 20_000;
/** The longest Orca allows. */
const REQUEST_TIMEOUT_MS = 120_000;

const errorCode = (err: unknown) => (err as { code?: unknown } | null)?.code;
const isToolbarAction = (type: string): type is Operating => type === 'fetch' || type === 'pull' || type === 'push';
const newSessionId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

/**
 * The graph tab's link to the worker. The worker can go away at any time
 * (Orca stops idle ones) and a post can be dropped; either ends the session,
 * and the tab opens a new one that refreshes everything.
 */
export class Connection {
  /** `lost`: reopening failed, and is tried again on the next check. */
  private state: 'new' | 'open' | 'opening' | 'lost' | 'closed' = 'new';
  private session = '';
  private receiver: FrameReceiver | null = null;
  private repo = '';
  private language = 'en';
  private seq = 0;
  private readonly waiting: Message[] = [];
  private pumping = false;
  private lastGetLog: Message | null = null;
  /** The toolbar action whose spinner is showing. */
  private running: Operating | null = null;

  constructor(private readonly plugin: PluginBridge, private readonly handlers: ConnectionHandlers) {
    plugin.on('gg.msg', chunk => { if (chunk.session === this.session) this.receiver?.receive(chunk); });
    plugin.on('gg.notify', notice => { if (notice.session === this.session) handlers.onNotify(notice.level, notice.message); });
    plugin.on('gg.closed', ({ session }) => {
      if (session !== this.session) return;
      this.state = 'closed';
      handlers.onClosed();
    });
  }

  /** Rejects with the worker's reason when the repository can't be opened. */
  async open(repo: string, language: string): Promise<void> {
    this.repo = repo;
    this.language = language;
    await this.start();
    this.state = 'open';
    setInterval(() => {
      if (this.state === 'open') void this.check();
      else if (this.state === 'lost') void this.reopen();
    }, PING_MS);
  }

  /** The webview app's postMessage. */
  send(message: Message): void {
    if (message.type === 'getLog') this.lastGetLog = message;
    if (this.state === 'closed') return;
    this.waiting.push(message);
    void this.pump();
  }

  /** Start a new session for the same repository. Never rejects. */
  async reopen(): Promise<void> {
    if (this.state === 'opening') return;
    const wasLost = this.state === 'lost';
    this.state = 'opening';
    try {
      await this.start({ getLog: this.lastGetLog });
    } catch {
      // Say it once, then keep trying.
      if (!wasLost) this.handlers.onNotify('error', text('connectionFailed', this.language));
      this.setState('lost');
      return;
    }
    if (this.running) this.reportInterrupted();
    this.setState('open');
    void this.pump();
  }

  /** After an await: another tab may have taken over meanwhile. */
  private setState(next: 'open' | 'lost'): void {
    if (this.state === 'opening') this.state = next;
  }

  private async start(resume?: OpenRequest['resume']): Promise<void> {
    // Set before asking: the worker's first messages can overtake its answer.
    const session = newSessionId();
    this.session = session;
    this.seq = 0;
    this.receiver = new FrameReceiver(
      message => this.deliver(message),
      () => { if (this.session === session) this.sessionOver(); },
    );
    const { repo, language } = this;
    await this.plugin.request('gg.open', { session, repo, language, ...(resume && { resume }) }, { timeoutMs: REQUEST_TIMEOUT_MS });
  }

  private deliver(message: unknown): void {
    if (this.running && endsOperating(this.running, message as ExtensionMessage)) this.running = null;
    this.handlers.deliver(message);
  }

  private sessionOver(): void {
    if (this.state === 'open') void this.reopen();
  }

  private async check(): Promise<void> {
    const { session } = this;
    const alive = await this.plugin.request('gg.ping', { session }).then(
      reply => reply.alive,
      // Too busy to answer in time is not gone.
      (err: unknown) => errorCode(err) === 'timeout',
    );
    if (!alive && session === this.session) this.sessionOver();
  }

  /** Sends what is waiting, one request at a time so it arrives in order. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.state === 'open' && this.waiting.length) {
        const message = this.waiting[0];
        const { session } = this;
        if (isToolbarAction(message.type)) this.running = message.type;
        try {
          await this.request(message);
          this.waiting.shift();
        } catch (err) {
          if (errorCode(err) === 'conflict') {
            // The worker never ran it: it stays first in line.
            if (isToolbarAction(message.type)) this.running = null;
            if (session === this.session) this.sessionOver();
          } else {
            // It may have run: never repeat it.
            this.waiting.shift();
            if (message.type !== 'getLog') this.reportInterrupted();
            await this.check();
          }
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  private async request(message: Message): Promise<void> {
    const { session } = this;
    const seq = ++this.seq;
    const parts = splitText(JSON.stringify(message), REQUEST_CHUNK_CHARS);
    for (const [index, part] of parts.entries()) {
      await this.plugin.request('gg.send', { session, seq, index, total: parts.length, gzip: false, part }, { timeoutMs: REQUEST_TIMEOUT_MS });
    }
  }

  /** An error without a source also ends the toolbar's spinner. */
  private reportInterrupted(): void {
    this.running = null;
    this.handlers.deliver({ type: 'error', payload: { message: text('actionInterrupted', this.language) } });
  }
}
