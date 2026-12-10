/**
 * Content-Security-Policy for the Git Graph+ webview. `script-src` allows the
 * webview's own resource origin as well as the nonce: the nonce-tagged entry
 * script lazy-loads chunks (Shiki languages, the regex engine) with dynamic
 * `import()`, and those requests carry no nonce, so a nonce-only policy blocks
 * them and diff syntax highlighting silently never loads. `'wasm-unsafe-eval'`
 * lets Shiki compile its Oniguruma regex engine (WebAssembly, as the editor
 * tokenizes with); it allows no JavaScript eval.
 */
export function webviewCsp(cspSource: string, nonce: string): string {
  return [
    `default-src 'none'`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}' ${cspSource} 'wasm-unsafe-eval'`,
    `img-src ${cspSource} data:`,
    `font-src ${cspSource}`,
  ].join('; ') + ';';
}
