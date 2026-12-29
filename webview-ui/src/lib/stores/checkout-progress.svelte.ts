import type { ExtensionMessage } from '../../../../src/utils/message-bus';
import { tagRef } from '../../../../src/git/ref-names';
import type { Ref } from '../types';

/** As long as `.motion-wait` hides a loading sign: most checkouts are done by then. */
const SLOW_MS = 200;

/** The checkout that is under way, for the badge of its branch or tag to say so. */
class CheckoutProgress {
  /** What is being checked out, once that takes a while. */
  private slowRef = $state<string | null>(null);
  private operation: 'checkout' | 'fastForward' | null = null;
  /** git is done: the graph that shows it is on its way. */
  private done = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  start(ref: string, operation: 'checkout' | 'fastForward' = 'checkout'): void {
    this.clear();
    this.operation = operation;
    this.timer = setTimeout(() => { this.slowRef = ref; }, SLOW_MS);
  }

  clear(): void {
    clearTimeout(this.timer);
    this.slowRef = null;
    this.operation = null;
    this.done = false;
  }

  isFor(ref: Ref): boolean {
    if (this.slowRef === null) return false;
    return ref.type === 'branch' ? ref.name === this.slowRef : ref.type === 'tag' && tagRef(ref.name) === this.slowRef;
  }

  /** It ends with the graph that shows the new HEAD, not before: the badge would
   *  have its old icon again for a moment. A refresh on the way doesn't end it. */
  receive(msg: ExtensionMessage): void {
    if (this.operation === null) return;
    switch (msg.type) {
      case 'operationComplete':
        if (msg.payload.operation === this.operation) this.done = true;
        break;
      case 'headMoved':
      case 'fullRefresh':
      case 'logData':
        if (this.done) this.clear();
        break;
      case 'error':
        if (!msg.payload.source || msg.payload.source === this.operation) this.clear();
        break;
      case 'conflictData':
      case 'notGitRepo':
        this.clear();
        break;
    }
  }
}

export const checkoutProgress = new CheckoutProgress();
