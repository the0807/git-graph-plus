import { describe, it, expect, afterEach } from 'vitest';
import { isTypingInField } from '../typing-target';

afterEach(() => { document.body.innerHTML = ''; });

describe('isTypingInField', () => {
  it('is true for text fields', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(isTypingInField(document.createElement(tag))).toBe(true);
    }
  });

  it('is true for editable content', () => {
    const div = document.createElement('div');
    div.contentEditable = 'true';
    document.body.appendChild(div);
    // jsdom doesn't compute isContentEditable, so stand in for the browser.
    Object.defineProperty(div, 'isContentEditable', { value: true });
    expect(isTypingInField(div)).toBe(true);
  });

  it('is false for other elements and for no focus', () => {
    expect(isTypingInField(document.createElement('div'))).toBe(false);
    expect(isTypingInField(null)).toBe(false);
  });

  it('reads the focused element by default', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    expect(isTypingInField()).toBe(true);
    input.blur();
    expect(isTypingInField()).toBe(false);
  });
});
