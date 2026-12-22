import type { FrameTask, TaskMessage } from './protocol';

/** What the worker asked one tab to do, until the tab answers. */
export class FrameTasks {
  private readonly open = new Map<number, (answer: string | null) => void>();
  private lastId = 0;
  private disposed = false;

  constructor(private readonly send: (message: TaskMessage) => void) {}

  /** The pressed button of a question, `done` for the rest, or null when the
   *  user cancelled or the tab went away. */
  run(task: FrameTask): Promise<string | null> {
    if (this.disposed) return Promise.resolve(null);
    const id = ++this.lastId;
    return new Promise(resolve => {
      this.open.set(id, resolve);
      this.send({ type: 'gg.task', id, task });
    });
  }

  answer(id: number, answer: string | null): void {
    this.open.get(id)?.(answer);
    this.open.delete(id);
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.open.keys()]) this.answer(id, null);
  }
}
