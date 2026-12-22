/** `value` as one word of a POSIX shell, which reads nothing in it. */
export function shellQuote(value: string): string {
  if (value.includes('\0')) throw new Error('An argument can not hold a NUL character');
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
