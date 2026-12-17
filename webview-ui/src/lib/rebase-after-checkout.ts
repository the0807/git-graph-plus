import type { ExtensionMessage } from './vscode-api';

/**
 * What a host message means for an interactive rebase held until its branch
 * is checked out (`modalStore.rebaseAfterCheckout`): the checkout completed,
 * so open the editor; the checkout failed, so drop it, or a later unrelated
 * checkout would open it; or neither. Only the checkout's own error counts:
 * a background failure (stats, signatures) during it must not cancel it.
 */
export function rebaseAfterCheckoutStep(msg: ExtensionMessage): 'open' | 'cancel' | null {
  if (msg.type === 'operationComplete' && msg.payload.operation === 'checkout') return 'open';
  if (msg.type === 'error' && (!msg.payload.source || msg.payload.source === 'checkout')) return 'cancel';
  return null;
}
