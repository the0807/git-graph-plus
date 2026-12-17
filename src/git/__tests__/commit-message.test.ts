import { describe, it, expect } from 'vitest';
import { fullMessage } from '../commit-message';

describe('fullMessage', () => {
  it('joins subject and body with a blank line, or is the subject alone', () => {
    expect(fullMessage({ subject: 'fix: x', body: 'why' })).toBe('fix: x\n\nwhy');
    expect(fullMessage({ subject: 'fix: x', body: '' })).toBe('fix: x');
    expect(fullMessage({ subject: 'fix: x' })).toBe('fix: x');
  });
});
