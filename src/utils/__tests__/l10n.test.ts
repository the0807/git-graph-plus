import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolve } from 'node:path';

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

import { initL10n, t } from '../l10n';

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
    expect(t('fetchFailed', 'boom')).toBe('Fetch failed: boom');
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
    expect(t('noSuchKey')).toBe('noSuchKey');
  });

  it('returns ids unchanged before initL10n has loaded the bundle', () => {
    initL10n('/nonexistent');
    expect(t('branchCurrent')).toBe('branchCurrent');
  });
});
