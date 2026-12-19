// Issue #80: a high-contrast light theme puts `vscode-high-contrast` and
// `vscode-high-contrast-light` (not `vscode-light`) on <body>. The high-contrast `.ref-badge` rule comes
// last, so it wins the text color while the light rules above supply the pale
// fills — a hardcoded white made tags/branches/stashes unreadable. The rule
// must use a theme color that is white in HC dark and dark in HC light.
//
// happy-dom does not apply stylesheets, so these assertions read the source:
// they pin the exact declarations that caused the bug. The badge colors live
// in global.css, shared by the graph, the details panel and the hover card.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');

const COMPONENTS = [
  '../components/graph/CommitGraph.svelte',
  '../components/commit/CommitDetails.svelte',
  '../components/common/CommitHoverCard.svelte',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ruleBody(source: string, selector: string): string {
  const pattern = new RegExp(`${escapeRegExp(selector).replace(/ /g, '\\s+')}\\s*\\{([^}]*)\\}`);
  const match = source.match(pattern);
  if (!match) throw new Error(`CSS rule not found: ${selector}`);
  return match[1];
}

describe('high-contrast ref badges (#80)', () => {
  const body = ruleBody(read('../styles/global.css'), 'body.vscode-high-contrast .ref-badge');

  it('does not hardcode a white text color', () => {
    expect(body).not.toMatch(/color:\s*(#fff\b|#ffffff\b|white\b)/i);
  });

  it('uses an adaptive theme foreground (white in HC dark, black in HC light)', () => {
    expect(body).toMatch(/color:\s*var\(--vscode-strongForeground/);
    expect(body).toContain('var(--vscode-foreground, #fff)');
  });

  it.each(COMPONENTS)('is not overridden by a component copy (%s)', (file) => {
    expect(read(file)).not.toMatch(/vscode-high-contrast\)?\s*\.ref-badge/);
  });
});

describe('light theme rules', () => {
  it('cover high-contrast light too, which does not carry vscode-light', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..');
    const styled = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(f => /\.(svelte|css)$/.test(f));
    expect(styled.length).toBeGreaterThan(0);
    expect(styled.filter(f => readFileSync(join(src, f), 'utf8').includes('body.vscode-light'))).toEqual([]);
  });
});
