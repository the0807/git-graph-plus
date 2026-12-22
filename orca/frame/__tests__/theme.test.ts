import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { themeCss } from '../theme';

const WEBVIEW = resolve(__dirname, '../../../webview-ui/src');

describe('themeCss', () => {
  it('defines every --vscode-* variable the webview uses without a fallback', () => {
    const files = readdirSync(WEBVIEW, { recursive: true, encoding: 'utf8' })
      .filter(f => /\.(svelte|css|ts)$/.test(f) && !f.includes('__tests__'));
    const used = new Set(files.flatMap(f =>
      [...readFileSync(join(WEBVIEW, f), 'utf8').matchAll(/var\((--vscode-[\w-]+)\s*\)/g)].map(m => m[1])));
    expect(used.size).toBeGreaterThan(20);
    const css = themeCss();
    expect([...used].filter(name => !css.includes(`${name}:`))).toEqual([]);
  });
});
