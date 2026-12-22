import { endsOperating, type Operating } from '../../webview-ui/src/lib/operating';
import type { ExtensionMessage } from '../../src/utils/message-bus';
import { REQUEST_CHUNK_CHARS, splitText, type Events, type NotifyLevel, type OpenRequest, type Requests } from '../worker/protocol';
import { text } from '../worker/strings';
import { FrameReceiver } from './receiver';
import { isViewMessage } from './view-messages';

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
  /** Whether the user can see the tab. Orca keeps hidden tabs running. */
  isVisible(): boolean;
}

type Message = { type: string };
type Waiting = { message: Message; /** It failed once already. */ retried?: boolean };

/** Finds out within this time that Orca stopped an idle worker. */
const PING_MS = 20_000;
/** Posts and answers can overtake each other: time for a post to arrive. */
const POST_GRACE_MS = 5_000;
/** The longest Orca allows. */
const REQUEST_TIMEOUT_MS = 120_000;
/** Tries in a row when messages are lost while opening. */
const OPEN_ATTEMPTS = 3;

const errorCode = (err: unknown) => (err as { code?: unknown } | null)?.code;
const isToolbarAction = (type: string): type is Operating => type === 'fetch' || type === 'pull' || type === 'push';
const newSessionId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

/**
 * The graph tab's link to the worker. The worker can go away at any time
 * (Orca stops idle ones) and a post can be dropped; either ends the session,
 * and the tab opens a new one that refreshes everything.
 *
 * - `new`: not opened yet, or the first open failed.
 * - `opening`: waiting for the worker to accept a session.
 * - `open`: the only state in which anything is sent.
 * - `lost`: reopening failed, and is tried again on the next check.
 * - `closed`: another tab took over, or the session ended while this one was
 *   hidden. The worker serves one tab, so a hidden one must not take it from
 *   the tab in view: this one reopens when it is shown, or the user asks.
 */
export class Connection {
  private state: 'new' | 'opening' | 'open' | 'lost' | 'closed' = 'new';
  private session = '';
  private receiver: FrameReceiver | null = null;
  /** The session being opened lost a message already. */
  private broken = false;
  /** The repository the tab was opened for. */
  private repo = '';
  /** The one it shows: the dropdown also leads to submodules. */
  private activeRepo = '';
  private language = 'en';
  private seq = 0;
  private waiting: Waiting[] = [];
  private pumping = false;
  private lastGetLog: Message | null = null;
  /** The toolbar action whose spinner is showing. */
  private running: Operating | null = null;

  constructor(private readonly plugin: PluginBridge, private readonly handlers: ConnectionHandlers) {
    plugin.on('gg.msg', ({ chunks }) => {
      for (const chunk of chunks) {
        if (chunk.session === this.session) this.receiver?.receive(chunk);
      }
    });
    plugin.on('gg.notify', notice => { if (notice.session === this.session) handlers.onNotify(notice.level, notice.message); });
    plugin.on('gg.closed', ({ session }) => { if (session === this.session) this.close(); });
  }

  /** Rejects with the worker's reason when the repository can't be opened. */
  async open(repo: string, language: string): Promise<void> {
    this.repo = repo;
    this.activeRepo = repo;
    this.language = language;
    this.state = 'opening';
    try {
      await this.connect(false);
    } catch (err) {
      this.settle('new');
      throw err;
    }
    this.settle('open');
    setInterval(() => {
      if (this.state === 'open') void this.check();
      else if (this.state === 'lost' && this.handlers.isVisible()) void this.reopen();
    }, PING_MS);
  }

  /** The webview app's postMessage. */
  send(message: Message): void {
    if (message.type === 'getLog') this.lastGetLog = message;
    if (this.state !== 'open' && !isViewMessage(message.type)) {
      // After the app is done posting: it may show a spinner for it next.
      queueMicrotask(() => this.reportNotRun());
      return;
    }
    this.waiting.push({ message });
    void this.pump();
  }

  /** The tab came into view. True when it reopens for that. */
  shown(): boolean {
    if (this.state !== 'closed' && this.state !== 'lost') return false;
    void this.reopen();
    return true;
  }

  /** Start a new session for the same repository. Never rejects. */
  async reopen(): Promise<void> {
    if (this.state === 'opening') return;
    const wasLost = this.state === 'lost';
    this.leaveOpen('opening');
    try {
      await this.connect(true);
    } catch {
      // Say it once, then keep trying.
      if (!wasLost) this.handlers.onNotify('error', text('connectionFailed', this.language));
      this.settle('lost');
      return;
    }
    if (this.running) this.reportInterrupted();
    this.settle('open');
    void this.pump();
  }

  /** After an await: another tab may have taken over meanwhile. */
  private settle(next: 'new' | 'open' | 'lost'): void {
    if (this.state === 'opening') this.state = next;
  }

  /** Actions still waiting are dropped, not kept for the next session. */
  private leaveOpen(next: 'opening' | 'closed'): void {
    this.state = next;
    const views = this.waiting.filter(({ message }) => isViewMessage(message.type));
    if (views.length < this.waiting.length) this.reportNotRun();
    this.waiting = views;
  }

  private close(): void {
    if (this.state === 'closed') return;
    this.leaveOpen('closed');
    this.handlers.onClosed();
  }

  private async connect(resume: boolean): Promise<void> {
    for (let attempt = 0; attempt < OPEN_ATTEMPTS; attempt++) {
      this.broken = false;
      await this.start(resume ? { getLog: this.lastGetLog, repo: this.activeRepo } : undefined);
      if (!this.broken || this.state === 'closed') return;
    }
    throw new Error('Messages were lost while opening');
  }

  private async start(resume: OpenRequest['resume']): Promise<void> {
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

  private deliver(value: unknown): void {
    const message = value as ExtensionMessage;
    if (this.running && endsOperating(this.running, message)) this.running = null;
    if (message.type === 'repoList') this.activeRepo = message.payload.active;
    // The filters were the old repository's.
    if (message.type === 'repoChanged' && message.payload.what === 'repo') this.lastGetLog = null;
    this.handlers.deliver(message);
  }

  private sessionOver(): void {
    if (this.state !== 'open') this.broken = true;
    else if (this.handlers.isVisible()) void this.reopen();
    else this.leaveOpen('closed');
  }

  /** Asks the worker whether the session still stands, and acts on the answer. */
  private async check(): Promise<void> {
    const { session } = this;
    const reply = await this.plugin.request('gg.ping', { session }).catch((err: unknown) => (
      // Too busy to answer in time is not gone.
      errorCode(err) === 'timeout' ? null : { status: 'unknown' as const }
    ));
    if (!reply || session !== this.session || this.state !== 'open') return;
    if (reply.status === 'replaced') this.close();
    else if (reply.status === 'unknown') this.sessionOver();
    else {
      // Nothing after it would show that the last message was dropped.
      setTimeout(() => {
        if (session === this.session && this.receiver && this.receiver.received < reply.seq) this.sessionOver();
      }, POST_GRACE_MS);
    }
  }

  /** Sends what is waiting, one request at a time so it arrives in order. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.state === 'open') {
        const next = this.waiting.shift();
        if (!next) break;
        await this.sendNext(next);
      }
    } finally {
      this.pumping = false;
    }
  }

  private async sendNext(next: Waiting): Promise<void> {
    const { type } = next.message;
    const { session } = this;
    const toolbar = isToolbarAction(type);
    if (toolbar) this.running = type;
    try {
      await this.request(next.message);
    } catch (err) {
      const refused = errorCode(err) === 'conflict';
      if (isViewMessage(type)) {
        if (refused || !next.retried) this.waiting.unshift({ message: next.message, retried: !refused });
      } else if (refused) {
        // The worker never ran it.
        this.reportNotRun();
      } else if (!toolbar || this.running === type) {
        // It may have run. A reconnect has reported a toolbar action already.
        this.reportInterrupted();
      }
      await this.check();
      // Refused, so it is over whatever the worker says.
      if (refused && session === this.session && this.state === 'open') this.sessionOver();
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

  private reportInterrupted(): void {
    this.reportError('actionInterrupted');
  }

  private reportNotRun(): void {
    this.reportError('actionNotRun');
  }

  /** An error without a source also ends the toolbar's spinner. */
  private reportError(key: 'actionInterrupted' | 'actionNotRun'): void {
    this.running = null;
    this.handlers.deliver({ type: 'error', payload: { message: text(key, this.language) } });
  }
}
