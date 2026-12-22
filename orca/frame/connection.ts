import type { ExtensionMessage } from '../../src/utils/message-bus';
import { REQUEST_CHUNK_CHARS, splitText, type DoneMessage, type Events, type FrameTask, type NotifyLevel, type OpenRequest, type Requests, type TaskMessage, type Theme, type View } from '../worker/protocol';
import { text } from '../worker/strings';
import { isViewMessage } from '../worker/view-messages';
import { FrameReceiver } from './receiver';

/** `orca.plugin`: this plugin's own worker. */
export interface PluginBridge {
  request<K extends keyof Requests>(name: K, input: Requests[K]['input'], options?: { timeoutMs?: number }): Promise<Requests[K]['output']>;
  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): unknown;
}

export interface ConnectionHandlers {
  /** A message for the webview app. */
  deliver(message: ExtensionMessage): void;
  onNotify(level: NotifyLevel, message: string): void;
  /** Does what the worker asks and resolves with its answer. Never rejects.
   *  `signal` aborts when the session that asked is over. */
  onTask(task: FrameTask, signal: AbortSignal): Promise<string | null>;
  /** Whether the user can see the tab. Orca keeps hidden tabs running. */
  isVisible(): boolean;
  /** Orca's theme now. */
  theme(): Theme;
}

type Message = { type: string };
type Waiting = { message: Message; /** It failed once already. */ retried?: boolean };

/** Finds out within this time that Orca stopped an idle worker. */
const PING_MS = 20_000;
/** Posts and answers can overtake each other: time for a post to arrive. */
const POST_GRACE_MS = 5_000;
/** The longest Orca allows. */
const REQUEST_TIMEOUT_MS = 120_000;
/** The wait before trying to reconnect again: doubled each time, up to the longest. */
const RETRY_MS = 20_000;
const LONGEST_RETRY_MS = 300_000;
/** Tries in a row when messages are lost while opening. */
const OPEN_ATTEMPTS = 3;

const errorCode = (err: unknown) => (err as { code?: unknown } | null)?.code;
const newSessionId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

/**
 * The graph tab's link to the worker. The worker can go away at any time
 * (Orca stops idle ones) and a post can be dropped; either ends the session,
 * and the tab opens a new one that refreshes everything.
 *
 * - `new`: not opened yet, or the first open failed.
 * - `opening`: waiting for the worker to accept a session.
 * - `open`: the only state in which anything is sent.
 * - `lost`: reopening failed, and is tried again after a while, or at once
 *   when the user does something.
 * - `asleep`: the session ended while the tab was hidden. Loading the graph
 *   again can wait until the tab is shown.
 */
export class Connection {
  private state: 'new' | 'opening' | 'open' | 'lost' | 'asleep' = 'new';
  private session = '';
  private receiver: FrameReceiver | null = null;
  /** The session being opened lost a message already. */
  private broken = false;
  /** What the tab was opened for. */
  private view: View = { repo: '', folder: '' };
  /** The one it shows: the dropdown also leads to submodules. */
  private activeRepo = '';
  private language = 'en';
  private seq = 0;
  /** The theme the worker knows. */
  private sentTheme: Theme | null = null;
  private waiting: Waiting[] = [];
  private pumping = false;
  private lastGetLog: Message | null = null;
  /** The actions sent whose end the worker has not told of, by number. */
  private readonly running = new Set<number>();
  /** Aborts the tasks of the current session. */
  private tasks = new AbortController();
  private retryMs = RETRY_MS;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly plugin: PluginBridge, private readonly handlers: ConnectionHandlers) {
    plugin.on('gg.msg', ({ chunks }) => {
      for (const chunk of chunks) {
        if (chunk.session === this.session) this.receiver?.receive(chunk);
      }
    });
    plugin.on('gg.notify', notice => { if (notice.session === this.session) handlers.onNotify(notice.level, notice.message); });
  }

  /** Rejects with the worker's reason when the repository can't be opened. */
  async open(view: View, language: string): Promise<void> {
    this.view = view;
    this.activeRepo = view.repo;
    this.language = language;
    this.state = 'opening';
    try {
      await this.connect(false);
    } catch (err) {
      this.state = 'new';
      throw err;
    }
    this.state = 'open';
    void this.syncTheme();
    setInterval(() => {
      if (this.state === 'open') void this.check();
    }, PING_MS);
  }

  /** The webview app's postMessage. */
  send(message: Message): void {
    if (message.type === 'getLog') this.lastGetLog = message;
    if (this.state === 'lost') void this.reopen();
    if (this.state !== 'open' && !isViewMessage(message.type)) {
      // After the app is done posting: it may show a spinner for it next.
      queueMicrotask(() => this.reportNotRun());
      return;
    }
    this.waiting.push({ message });
    void this.pump();
  }

  /** The tab came into view. */
  shown(): void {
    if (this.state === 'asleep' || this.state === 'lost') void this.reopen();
    // The session may have ended unnoticed: timers are slowed while hidden.
    else if (this.state === 'open') void this.check();
  }

  themeChanged(): void {
    void this.syncTheme();
  }

  private async syncTheme(): Promise<void> {
    const theme = this.handlers.theme();
    if (this.state !== 'open' || theme === this.sentTheme) return;
    const { session } = this;
    this.sentTheme = theme;
    try {
      await this.plugin.request('gg.theme', { session, theme });
    } catch {
      // Tried again with the next check, which also finds out about a lost session.
      if (session === this.session) this.sentTheme = null;
    }
  }

  /** Start a new session for the same repository. Never rejects. */
  private async reopen(): Promise<void> {
    if (this.state === 'opening') return;
    clearTimeout(this.retryTimer);
    const wasLost = this.state === 'lost';
    this.leaveOpen('opening');
    try {
      await this.connect(true);
    } catch (err) {
      // Say it once, then keep trying.
      const reason = err instanceof Error ? err.message : String(err);
      if (!wasLost) this.handlers.onNotify('error', `${text('connectionFailed', this.language)} ${reason}`);
      this.state = 'lost';
      // A hidden tab waits for shown() instead.
      this.retryTimer = setTimeout(() => { if (this.handlers.isVisible()) void this.reopen(); }, this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, LONGEST_RETRY_MS);
      return;
    }
    this.retryMs = RETRY_MS;
    this.state = 'open';
    void this.syncTheme();
    void this.pump();
  }

  /** Actions still waiting are dropped, not kept for the next session. */
  private leaveOpen(next: 'opening' | 'asleep'): void {
    this.state = next;
    if (this.running.size) this.reportInterrupted();
    this.running.clear();
    const views = this.waiting.filter(({ message }) => isViewMessage(message.type));
    if (views.length < this.waiting.length) this.reportNotRun();
    this.waiting = views;
  }

  private async connect(resume: boolean): Promise<void> {
    for (let attempt = 0; attempt < OPEN_ATTEMPTS; attempt++) {
      this.broken = false;
      await this.start(resume ? { getLog: this.lastGetLog, repo: this.activeRepo } : undefined);
      if (!this.broken) return;
    }
    throw new Error('Messages were lost while opening');
  }

  private async start(resume: OpenRequest['resume']): Promise<void> {
    // Set before asking: the worker's first messages can overtake its answer.
    const session = newSessionId();
    this.session = session;
    this.tasks.abort();
    this.tasks = new AbortController();
    this.seq = 0;
    this.receiver = new FrameReceiver(
      message => this.deliver(message),
      () => { if (this.session === session) this.sessionOver(); },
    );
    const { view, language } = this;
    const theme = this.handlers.theme();
    this.sentTheme = theme;
    await this.plugin.request('gg.open', { session, ...view, language, theme, ...(resume && { resume }) }, { timeoutMs: REQUEST_TIMEOUT_MS });
  }

  private deliver(value: unknown): void {
    const message = value as ExtensionMessage | DoneMessage | TaskMessage;
    if (message.type === 'gg.done') {
      this.running.delete(message.seq);
      return;
    }
    if (message.type === 'gg.task') {
      void this.runTask(message);
      return;
    }
    if (message.type === 'repoList') this.activeRepo = message.payload.active;
    // The filters were the old repository's.
    if (message.type === 'repoChanged' && message.payload.what === 'repo') this.lastGetLog = null;
    this.handlers.deliver(message);
  }

  private async runTask({ id, task }: TaskMessage): Promise<void> {
    const { session } = this;
    const { signal } = this.tasks;
    const answer = await this.handlers.onTask(task, signal);
    if (signal.aborted) return;
    // Lost with the session at worst, which ends the wait in the worker too.
    await this.plugin.request('gg.answer', { session, id, answer }).catch(() => this.check());
  }

  private sessionOver(): void {
    if (this.state !== 'open') this.broken = true;
    else if (this.handlers.isVisible()) void this.reopen();
    else this.leaveOpen('asleep');
  }

  /** Asks the worker whether the session still stands, and acts on the answer. */
  private async check(): Promise<void> {
    const { session } = this;
    const reply = await this.plugin.request('gg.ping', { session }).catch((err: unknown) => (
      // Too busy to answer in time is not gone.
      errorCode(err) === 'timeout' ? null : { status: 'unknown' as const }
    ));
    if (!reply || session !== this.session || this.state !== 'open') return;
    if (reply.status === 'unknown') this.sessionOver();
    else {
      void this.syncTheme();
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
    const seq = ++this.seq;
    if (!isViewMessage(type)) this.running.add(seq);
    try {
      await this.request(next.message, seq);
    } catch (err) {
      const refused = errorCode(err) === 'conflict';
      if (isViewMessage(type)) {
        if (refused || !next.retried) this.waiting.unshift({ message: next.message, retried: !refused });
      } else if (this.running.delete(seq)) {
        // Refused, it never ran; otherwise it may have. A session that ended
        // meanwhile has reported it already.
        if (refused) this.reportNotRun();
        else this.reportInterrupted();
      }
      await this.check();
      // Refused, so it is over whatever the worker says.
      if (refused && session === this.session && this.state === 'open') this.sessionOver();
    }
  }

  private async request(message: Message, seq: number): Promise<void> {
    const { session } = this;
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
    this.handlers.deliver({ type: 'error', payload: { message: text(key, this.language) } });
  }
}
