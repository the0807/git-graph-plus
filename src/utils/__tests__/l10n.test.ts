import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolve, join } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';

// vscode.l10n.t returns the message id unchanged when no bundle is loaded,
// which is always the case for English (VS Code's default language).
const h = vi.hoisted(() => ({ bundle: undefined as Record<string, string> | undefined }));

vi.mock('vscode', () => ({
  l10n: {
    t: (message: string, ...args: unknown[]) => {
      const template = h.bundle?.[message] ?? message;
      return template.replace(/\{(\d+)\}/g, (m, i) => (args[Number(i)] === undefined ? m : String(args[Number(i)])));
    },
  },
}));

import { initL10n, t, type L10nKey } from '../l10n';

const projectRoot = resolve(__dirname, '../../..');

describe('t', () => {
  beforeEach(() => {
    h.bundle = undefined;
    initL10n(projectRoot);
  });

  it('falls back to the English bundle when VS Code returns the id (English locale)', () => {
    expect(t('branchCurrent')).toBe('current');
  });

  it('formats positional arguments in the English fallback', () => {
    expect(t('checkedOut', 'main')).toBe('Checked out main');
    expect(t('pushAfterAmendFailed', 'boom')).toBe('Amend succeeded, but the follow-up push failed: boom');
  });

  it('uses the translated string when VS Code has a bundle for the locale', () => {
    h.bundle = { branchCurrent: '현재', checkedOut: '{0} 체크아웃됨' };
    expect(t('branchCurrent')).toBe('현재');
    expect(t('checkedOut', 'main')).toBe('main 체크아웃됨');
  });

  it('falls back to English for an id missing from the locale bundle', () => {
    h.bundle = { branchCurrent: '현재' };
    expect(t('checkedOut', 'dev')).toBe('Checked out dev');
  });

  it('returns an unknown id unchanged', () => {
    // The type rejects unknown ids; at runtime one still comes back as is.
    expect(t('noSuchKey' as L10nKey)).toBe('noSuchKey');
  });

  it('returns ids unchanged before initL10n has loaded the bundle', () => {
    initL10n('/nonexistent');
    expect(t('branchCurrent')).toBe('branchCurrent');
  });
});

describe('l10n bundles', () => {
  const read = (name: string) => JSON.parse(readFileSync(join(projectRoot, 'l10n', name), 'utf8')) as Record<string, string>;
  const en = read('bundle.l10n.json');

  /** Every literal id passed to `t('...')` in the extension host source. */
  function usedIds(): Set<string> {
    const ids = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) { if (entry.name !== '__tests__') walk(p); continue; }
        if (!entry.name.endsWith('.ts')) continue;
        for (const m of readFileSync(p, 'utf8').matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) ids.add(m[1]);
      }
    };
    walk(join(projectRoot, 'src'));
    return ids;
  }

  it('defines every id the source passes to t()', () => {
    const missing = [...usedIds()].filter(id => !(id in en));
    expect(missing).toEqual([]);
  });

  it.each(['bundle.l10n.ko.json', 'bundle.l10n.zh-cn.json'])('%s has exactly the English ids', (name) => {
    expect(Object.keys(read(name)).sort()).toEqual(Object.keys(en).sort());
  });
});
