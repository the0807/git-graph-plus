// What a commit hash looks like, in SHA-1 (40 hex digits) and SHA-256
// (64 hex digits) repositories alike. Imported by the webview too, so this
// module must stay free of vscode and Node imports.

/** A full commit hash: 40 hex digits (SHA-1) or 64 (SHA-256). */
export function isFullHash(value: string): boolean {
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value);
}

/** A commit hash, full or abbreviated to at least `minLength` hex digits. */
export function isHashLike(value: string, minLength = 7): boolean {
  return value.length >= minLength && /^[0-9a-f]{1,64}$/i.test(value);
}
