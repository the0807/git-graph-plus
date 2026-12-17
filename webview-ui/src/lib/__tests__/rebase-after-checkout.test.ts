import { describe, it, expect } from 'vitest';
import { rebaseAfterCheckoutStep } from '../rebase-after-checkout';

describe('rebaseAfterCheckoutStep', () => {
  it('opens the editor once the checkout completes', () => {
    expect(rebaseAfterCheckoutStep({ type: 'operationComplete', payload: { operation: 'checkout' } })).toBe('open');
    expect(rebaseAfterCheckoutStep({ type: 'operationComplete', payload: { operation: 'copied' } })).toBeNull();
  });

  it('cancels on the checkout\'s own error, or one with no source', () => {
    expect(rebaseAfterCheckoutStep({ type: 'error', payload: { message: 'x', source: 'checkout' } })).toBe('cancel');
    expect(rebaseAfterCheckoutStep({ type: 'error', payload: { message: 'x' } })).toBe('cancel');
  });

  it('ignores an unrelated background error', () => {
    expect(rebaseAfterCheckoutStep({ type: 'error', payload: { message: 'x', source: 'getStats' } })).toBeNull();
  });
});
