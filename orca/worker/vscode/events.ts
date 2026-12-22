import { AsyncResource } from 'async_hooks';
import { logFailure } from './host';

/** Anything with a dispose(); classes in src/ implement it. */
export abstract class Disposable {
  abstract dispose(): unknown;
}

export type Event<T> = (listener: (e: T) => unknown, thisArgs?: unknown, disposables?: Disposable[]) => Disposable;

export class EventEmitter<T> {
  private readonly listeners = new Set<(e: T) => unknown>();

  readonly event: Event<T> = (listener, thisArgs, disposables) => {
    // In the tab that registered it (scope.ts), whoever fires the event.
    const call = AsyncResource.bind((e: T) => listener.call(thisArgs, e));
    this.listeners.add(call);
    const subscription = { dispose: () => { this.listeners.delete(call); } };
    disposables?.push(subscription);
    return subscription;
  };

  /** A listener that fails doesn't keep the event from the others, and an
   *  async one's rejection is caught: unhandled, it would end the worker. */
  fire(e: T): void {
    for (const listener of [...this.listeners]) {
      try {
        const result = listener(e);
        if (result instanceof Promise) result.catch((err: unknown) => logFailure('event listener failed', err));
      } catch (err) {
        logFailure('event listener failed', err);
      }
    }
  }

  dispose(): void {
    this.listeners.clear();
  }
}
