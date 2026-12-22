import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { themeCss } from '../theme';

const ROOT = resolve(__dirname, '../../..');

describe('themeCss', () => {
  it('defines every --vscode-* variable the webview and the sidebar panel use without a fallback', () => {
    const files = ['webview-ui/src', 'orca/sidebar'].flatMap(folder => readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
      .filter(f => /\.(svelte|css|ts)$/.test(f) && !f.includes('__tests__')).map(f => join(ROOT, folder, f)));
    const used = new Set(files.flatMap(f =>
      [...readFileSync(f, 'utf8').matchAll(/var\((--vscode-[\w-]+)\s*\)/g)].map(m => m[1])));
    expect(used.size).toBeGreaterThan(20);
    const css = themeCss();
    expect([...used].filter(name => !css.includes(`${name}:`))).toEqual([]);
  });

  it("has the background of Orca's cards, not of its canvas, which a theme can paint darker than an editor", () => {
    expect(themeCss()).toContain('--vscode-editor-background:var(--orca-card);');
  });

  it('shows what is selected or checked in blue, not in the text color as Orca draws its buttons', () => {
    const [dark, light] = themeCss().split(':root.light');
    expect(dark).toContain('--vscode-button-background:#0078d4;');
    expect(light).toContain('--vscode-button-background:#005fb8;');
    expect(themeCss()).not.toContain('--orca-primary');
  });
});
