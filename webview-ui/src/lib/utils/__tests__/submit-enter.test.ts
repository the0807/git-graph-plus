import { describe, it, expect } from 'vitest';
import { isSubmitEnter } from '../submit-enter';

describe('isSubmitEnter', () => {
  it('is true for a plain Enter', () => {
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'Enter' }))).toBe(true);
  });

  it('is false for the Enter that ends an IME composition', () => {
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }))).toBe(false);
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 }))).toBe(false);
  });

  it('is false for another key', () => {
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'a' }))).toBe(false);
  });
});
