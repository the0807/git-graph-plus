import type { WorkerChannel } from './channel';
import { ChunkAssembler, type Chunk } from './protocol';
import { EventEmitter } from './vscode/events';
import { ViewColumn, type WebviewPanel } from './vscode/types';

/** One graph tab's connection to its MainPanel, as the webview panel MainPanel sees. */
export class GraphSession {
  private readonly received = new EventEmitter<unknown>();
  private readonly closed = new EventEmitter<void>();
  private readonly assembler = new ChunkAssembler(() => this.dispose());
  private disposed = false;
  /** The last message posted whole. */
  posted = 0;
  readonly panel: WebviewPanel;

  /**
   * @param tab Orca's id for the open tab.
   * @param onDispose Called once, before MainPanel hears of it.
   */
  constructor(readonly id: string, readonly tab: string, channel: WorkerChannel, private readonly onDispose: () => void) {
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
      visible: true,
      onDidDispose: this.closed.event,
      onDidChangeViewState: new EventEmitter<unknown>().event,
      // The user opened this tab themselves.
      reveal: () => {},
      dispose: () => this.dispose(),
    };
  }

  /** False when the session is over, also when this chunk shows one was lost. */
  receive(chunk: Chunk): boolean {
    const whole = this.assembler.add(chunk);
    if (whole) this.deliver(JSON.parse(whole.text));
    return !this.disposed;
  }

  /** Hand MainPanel a message from the tab. */
  deliver(message: unknown): void {
    if (!this.disposed) this.received.fire(message);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onDispose();
    this.closed.fire();
  }
}
