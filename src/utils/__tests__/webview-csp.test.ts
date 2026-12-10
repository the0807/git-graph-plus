import { describe, it, expect } from 'vitest';
import { webviewCsp } from '../webview-csp';

const SRC = 'https://abc.vscode-cdn.net';

function directive(csp: string, name: string): string[] {
  const d = csp.split(';').map(s => s.trim()).find(s => s.startsWith(name + ' '));
  return d ? d.split(/\s+/).slice(1) : [];
}

describe('webviewCsp', () => {
  it('lets the nonce-tagged entry script load its own lazy chunks (dynamic import of Shiki langs)', () => {
    const scripts = directive(webviewCsp(SRC, 'n0nce'), 'script-src');
    expect(scripts).toContain(`'nonce-n0nce'`);
    expect(scripts).toContain(SRC);
  });

  it('allows WebAssembly compilation (Shiki Oniguruma) but no JavaScript eval', () => {
    const scripts = directive(webviewCsp(SRC, 'n0nce'), 'script-src');
    expect(scripts).toContain(`'wasm-unsafe-eval'`);
    expect(scripts).not.toContain(`'unsafe-eval'`);
  });

  it('still blocks everything else by default and keeps inline scripts out', () => {
    const csp = webviewCsp(SRC, 'n0nce');
    expect(directive(csp, 'default-src')).toEqual([`'none'`]);
    expect(directive(csp, 'script-src')).not.toContain(`'unsafe-inline'`);
    expect(directive(csp, 'img-src')).toEqual([SRC, 'data:']);
  });
});
