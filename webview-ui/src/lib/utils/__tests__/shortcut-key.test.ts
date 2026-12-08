import { describe, it, expect } from 'vitest';
import { isShortcutKey } from '../shortcut-key';

describe('isShortcutKey', () => {
  it('matches a Latin letter on a QWERTY layout', () => {
    expect(isShortcutKey({ key: 'f', code: 'KeyF' }, 'f')).toBe(true);
    expect(isShortcutKey({ key: 'r', code: 'KeyR' }, 'f')).toBe(false);
  });

  it('ignores Caps Lock / Shift', () => {
    expect(isShortcutKey({ key: 'F', code: 'KeyF' }, 'f')).toBe(true);
  });

  it('falls back to the physical key on a non-Latin layout', () => {
    // Russian layout: the F key types 'а', the R key 'к'
    expect(isShortcutKey({ key: 'а', code: 'KeyF' }, 'f')).toBe(true);
    expect(isShortcutKey({ key: 'к', code: 'KeyR' }, 'r')).toBe(true);
    expect(isShortcutKey({ key: 'к', code: 'KeyR' }, 'f')).toBe(false);
    // Greek
    expect(isShortcutKey({ key: 'φ', code: 'KeyF' }, 'f')).toBe(true);
    // IME composition
    expect(isShortcutKey({ key: 'Process', code: 'KeyF' }, 'f')).toBe(true);
  });

  it('trusts the typed Latin letter on remapped Latin layouts', () => {
    // Dvorak: the letter 'f' sits on the physical Y key
    expect(isShortcutKey({ key: 'f', code: 'KeyY' }, 'f')).toBe(true);
    expect(isShortcutKey({ key: 'y', code: 'KeyF' }, 'f')).toBe(false);
  });

  it('matches digits, including AZERTY where the 1 key types "&"', () => {
    expect(isShortcutKey({ key: '1', code: 'Digit1' }, '1')).toBe(true);
    expect(isShortcutKey({ key: '&', code: 'Digit1' }, '1')).toBe(true);
    expect(isShortcutKey({ key: '&', code: 'Digit1' }, '2')).toBe(false);
  });
});
