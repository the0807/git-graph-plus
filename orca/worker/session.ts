import type { WorkerChannel } from './channel';
import { FrameTasks } from './frame-tasks';
import { ChunkAssembler, type Chunk, type DoneMessage } from './protocol';
import { isViewMessage } from './view-messages';
import { EventEmitter } from './vscode/events';
import type { PanelScope } from './vscode/scope';
import type { MainPanel } from '../../src/panels/MainPanel';
import { TabVisibility, type TabSession } from './sessions';
import { ViewColumn, type WebviewPanel } from './vscode/types';

/** One graph tab's connection to its MainPanel, as the webview panel MainPanel sees. */
export class GraphSession implements TabSession {
  private readonly received = new EventEmitter<unknown>();
  private readonly closed = new EventEmitter<void>();
  private readonly assembler = new ChunkAssembler(() => this.dispose());
  private disposed = false;
  /** The last message posted whole. */
  posted = 0;
  readonly panel: WebviewPanel;
  readonly tasks: FrameTasks;
  readonly visibility = new TabVisibility();
  /** Set once the tab's MainPanel runs. */
  scope: PanelScope | null = null;
  graph: MainPanel | null = null;

  /**
   * @param tab Orca's id for the open tab.
   * @param onReveal Brings the tab to the front.
   * @param onDispose Called once, before MainPanel hears of it.
   */
  constructor(
    readonly id: string, readonly tab: string, private readonly channel: WorkerChannel,
    onReveal: () => void, private readonly onDispose: () => void,
  ) {
    this.tasks = new FrameTasks(message => channel.send(message));
    const { visibility } = this;
    this.panel = {
      webview: {
        // The tab loads its own page; MainPanel's html is not used.
        html: '',
        options: {},
        cspSource: '',
        onDidReceiveMessage: this.received.event,
        asWebviewUri: uri => uri,
        postMessage: async message => {
          if (this.disposed) return false;
          channel.send(message);
          return true;
        },
      },
      viewColumn: ViewColumn.One,
      get visible() { return visibility.visible; },
      onDidDispose: this.closed.event,
      onDidChangeViewState: visibility.onChange,
      reveal: () => { if (!this.disposed) onReveal(); },
      dispose: () => this.dispose(),
    };
  }

  /** False when the session is over, also when this chunk shows one was lost. */
  receive(chunk: Chunk): boolean {
    const whole = this.assembler.add(chunk);
    if (whole) void this.handle(JSON.parse(whole.text) as { type: string }, chunk.seq);
    return !this.disposed;
  }

  /** Hand MainPanel a message from the tab. Never rejects. */
  async deliver(message: unknown): Promise<void> {
    if (!this.disposed) await this.received.fireAndWait(message);
  }

  private async handle(message: { type: string }, seq: number): Promise<void> {
    await this.deliver(message);
    const done: DoneMessage = { type: 'gg.done', seq };
    if (!this.disposed && !isViewMessage(message.type)) this.channel.send(done);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tasks.dispose();
    this.onDispose();
    this.closed.fire();
  }
}
