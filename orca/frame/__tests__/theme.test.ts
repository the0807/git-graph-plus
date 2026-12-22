import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { hasHue, themeCss } from '../theme';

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

  it('sets fields off from the background, with the border Orca gives them', () => {
    expect(themeCss()).toContain('--vscode-input-background:var(--orca-secondary);');
    expect(themeCss()).toContain('--vscode-input-border:var(--orca-input);');
  });

  it('shows what is selected or checked in blue, unless the theme has a color for its buttons', () => {
    const [base, own] = themeCss().split(':root[data-gg-accent]');
    const [dark, light] = base.split(':root.light');
    expect(dark).toContain('--vscode-button-background:#0078d4;');
    expect(light).toContain('--vscode-button-background:#005fb8;');
    expect(base).not.toContain('--orca-primary');
    expect(own).toContain('--vscode-button-background:var(--orca-primary);');
    expect(own).toContain('--vscode-button-foreground:var(--orca-primary-foreground);');
  });

  it('tints a selected row with the button color, apart from the gray of a hovered one', () => {
    const [dark, light] = themeCss().split(':root.light');
    expect(dark).toContain('--vscode-list-activeSelectionBackground:color-mix(in srgb, var(--vscode-button-background) 50%, transparent);');
    expect(dark).toContain('--vscode-list-activeSelectionForeground:#ffffff;');
    expect(light).toContain('--vscode-list-activeSelectionBackground:color-mix(in srgb, var(--vscode-button-background) 20%, transparent);');
    expect(light).toContain('--vscode-list-activeSelectionForeground:var(--orca-foreground);');
    expect(themeCss()).not.toContain('--vscode-list-activeSelectionBackground:var(--orca-accent)');
  });
});

describe('hasHue', () => {
  it.each([[[0, 120, 212]], [[130, 170, 255]], [[255, 121, 198]], [[90, 30, 30]]])('is true for the color %j', rgb => {
    expect(hasHue(rgb)).toBe(true);
  });

  it.each([[[250, 250, 250]], [[23, 23, 23]], [[248, 248, 242]], [[30, 41, 59]]])('is false for %j, a white, gray or black', rgb => {
    expect(hasHue(rgb)).toBe(false);
  });
});
