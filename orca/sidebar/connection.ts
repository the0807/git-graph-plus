import { errorCode, PING_MS, REQUEST_TIMEOUT_MS, WorkerSession, type PluginBridge, type SessionHandlers } from '../frame/worker-session';
import type { NotifyLevel, Requests, ServerProblem, SidebarMessage, SidebarView } from '../worker/protocol';
import { text } from '../worker/strings';

/** The wait before trying to open again: doubled each time, up to the longest. */
const RETRY_MS = 20_000;
const LONGEST_RETRY_MS = 300_000;

/** What Orca tells of the workspace in view. It leaves out some ids, those of
 *  SSH workspaces among them. */
export type WorkspaceContext = { workspaceId?: string } | null;

export interface SidebarHandlers {
  deliver(message: SidebarMessage): void;
  onNotify(level: NotifyLevel, message: string): void;
  /** It can't be opened now, and why. */
  onFailed(message: string): void;
  onTask: SessionHandlers['onTask'];
  isVisible(): boolean;
}

/** The sidebar panel's link to the worker. As with the graph tab's, a session
 *  can end at any time; the panel then opens another, which sends everything. */
export class SidebarConnection {
  private state: 'closed' | 'opening' | 'open' | 'lost' = 'closed';
  private session: WorkerSession | null = null;
  /** The session the panel's content is from: after another workspace came
   *  into view, the one before until the new content arrives. */
  private showing: WorkerSession | null = null;
  /** Undefined while the worker has not said it. */
  private workspaceId: string | null | undefined = null;
  private shows = 0;
  private retryMs = RETRY_MS;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly plugin: PluginBridge, private readonly language: string, private readonly handlers: SidebarHandlers) {
    plugin.on('gg.msg', payload => this.session?.receive(payload));
    plugin.on('gg.notify', notice => { if (notice.session === this.session?.id) handlers.onNotify(notice.level, notice.message); });
    setInterval(() => { if (this.state === 'open') void this.session?.check(); }, PING_MS);
  }

  /** The workspace in view; Orca also tells when only its terminals change. */
  show(context: WorkspaceContext): void {
    const turn = ++this.shows;
    if (!context || context.workspaceId) {
      this.showWorkspace(context?.workspaceId ?? null);
      return;
    }
    // One that can't be told now is asked for again on opening.
    void this.askWorkspace().catch(() => undefined).then(id => { if (turn === this.shows) this.showWorkspace(id); });
  }

  private askWorkspace(): Promise<string | null> {
    return this.plugin.request('gg.sidebar.workspace', null);
  }

  private showWorkspace(workspaceId: string | null | undefined): void {
    if (this.state !== 'closed' && workspaceId === this.workspaceId) return;
    this.workspaceId = workspaceId;
    void this.open();
  }

  /** The user asks to try again. */
  retry(): void {
    this.workspaceId ??= undefined;
    void this.open();
  }

  /** The panel came into view. */
  shown(): void {
    if (this.state === 'lost') void this.open();
    else if (this.state === 'open') void this.session?.check();
  }

  /** The panel went out of view. */
  hidden(): void {
    if (this.state === 'open') void this.session?.syncVisible();
  }

  /** Open or close a row, or the section (`id` null). */
  toggle(view: SidebarView, id: string | null, open: boolean): void {
    // Lost with the connection, which is noticed here: harmless, and the new
    // session sends what is open.
    void this.request('gg.sidebar.toggle', session => ({ session, view, id, open }), () => {});
  }

  run(command: string, view: SidebarView, id: string | null): void {
    void this.request('gg.sidebar.run', session => ({ session, view, id, command }), key => this.report(key));
  }

  click(view: SidebarView, id: string): void {
    void this.request('gg.sidebar.click', session => ({ session, view, id }), key => this.report(key));
  }

  /** How the user said to reach the server, null to say it again. Resolves
   *  with why it can't be used. */
  async chooseServer(choice: string | null): Promise<ServerProblem | null> {
    const { session } = this;
    try {
      if (!session) throw new Error();
      // The picker the user sees is of another workspace.
      if (session !== this.showing) return { message: text('serverNotChanged', this.language), detail: '' };
      const problem = await this.plugin.request('gg.sidebar.server', { session: session.id, choice }, { timeoutMs: REQUEST_TIMEOUT_MS });
      if (problem) return problem;
    } catch (err) {
      return { message: text('serverFailed', this.language), detail: err instanceof Error ? err.message : String(err) };
    }
    // Also when another workspace came into view meanwhile: one on the same
    // server asks for it too.
    void this.open();
    return null;
  }

  private report(key: 'actionNotRun' | 'actionInterrupted'): void {
    this.handlers.onNotify('error', text(key, this.language));
  }

  /** Never rejects. */
  private async request<K extends keyof Requests>(
    name: K, input: (session: string) => Requests[K]['input'], failed: (key: 'actionNotRun' | 'actionInterrupted') => void,
  ): Promise<void> {
    const { session } = this;
    if (this.state !== 'open' || !session) {
      failed('actionNotRun');
      if (this.state === 'lost') void this.open();
      return;
    }
    try {
      await this.plugin.request(name, input(session.id));
    } catch (err) {
      const refused = errorCode(err) === 'conflict';
      failed(refused ? 'actionNotRun' : 'actionInterrupted');
      if (!refused) await session.check();
      else if (session === this.session) this.over();
    }
  }

  private async open(): Promise<void> {
    clearTimeout(this.retryTimer);
    this.session?.end();
    this.state = 'opening';
    const session: WorkerSession = this.session = new WorkerSession(this.plugin, {
      deliver: message => {
        this.showing = session;
        this.handlers.deliver(message as SidebarMessage);
      },
      onTask: this.handlers.onTask,
      isVisible: this.handlers.isVisible,
      onOver: () => this.over(),
    });
    const { language } = this;
    try {
      const workspaceId = this.workspaceId === undefined ? await this.askWorkspace() : this.workspaceId;
      if (session !== this.session) return;
      this.workspaceId = workspaceId;
      await this.plugin.request('gg.sidebar.open', { session: session.id, workspaceId, language }, { timeoutMs: REQUEST_TIMEOUT_MS });
    } catch (err) {
      if (session !== this.session) return;
      this.lost();
      this.handlers.onFailed(`${text('connectionFailed', language)} ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    // Unless a message was lost meanwhile.
    if (session !== this.session || this.state !== 'opening') return;
    this.state = 'open';
    void session.syncVisible();
    this.retryMs = RETRY_MS;
  }

  private over(): void {
    // At once only when it had been open, or losing messages while opening
    // would go round without a pause.
    if (this.state === 'open' && this.handlers.isVisible()) void this.open();
    else this.lost();
  }

  private lost(): void {
    this.state = 'lost';
    clearTimeout(this.retryTimer);
    // Out of view it waits for shown() instead.
    this.retryTimer = setTimeout(() => { if (this.handlers.isVisible()) void this.open(); }, this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, LONGEST_RETRY_MS);
  }
}
