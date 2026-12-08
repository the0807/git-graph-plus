/**
 * Whether a keydown is the shortcut key `char` (a single Latin letter or digit),
 * independent of keyboard layout and Caps Lock.
 *
 * `e.key` is the layout's character, so Ctrl+F on a Russian layout reports 'а'
 * and with Caps Lock 'F'. A Latin `e.key` is trusted as is (so Dvorak/AZERTY
 * users press the letter they see); any other value (Cyrillic, Greek, IME
 * 'Process', AZERTY's '&' on the 1 key, ...) falls back to the physical key.
 */
export function isShortcutKey(e: Pick<KeyboardEvent, 'key' | 'code'>, char: string): boolean {
  const want = char.toLowerCase();
  const key = e.key.length === 1 ? e.key.toLowerCase() : '';
  if (/^[a-z0-9]$/.test(key)) return key === want;
  const code = /^[0-9]$/.test(want) ? `Digit${want}` : `Key${want.toUpperCase()}`;
  return e.code === code;
}
