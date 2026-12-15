/** ASCII control characters (NUL, newline, ESC, DEL, ...). */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;

/** Whether a user-supplied value carries control characters, which never
 *  belong in a ref, URL, config value or search term passed to git. */
export function hasControlChars(value: string): boolean {
  return CONTROL_CHARS_RE.test(value);
}
