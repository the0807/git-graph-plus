import { describe, it, expect, vi, beforeEach } from 'vitest';

// The config helpers read `gitGraphPlus.*` settings via the VS Code config API.
// The mock lets each test control what a given key returns; `undefined` means
// "not set", so the getter hands back the caller-supplied default.
const h = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  // What inspect() reports per key: which scopes define it.
  scopes: {} as Record<string, Record<string, unknown>>,
}));

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: () => ({
      get: (key: string, def: number) => (h.values[key] === undefined ? def : h.values[key]),
      inspect: (key: string) => h.scopes[key] ?? {},
    }),
  },
}));

import { readTimeoutMs, readInitialCommitCount, readLoadMoreCommitCount, readAutoLoadHistory, readCommitDetailsDefaultTab, readCommitDetailsLayout, readGraphStyle, readAvatarMode, readDateFormat, readAutoRefresh, readGraphSortOrder, readBranchBadgeBarWidth, readEditorTabSize, readModalDefaults } from '../config';

beforeEach(() => { h.values = {}; h.scopes = {}; });

/** What `read` returns for each raw value of the setting `key`. */
function readEach<T>(key: string, read: () => T, values: unknown[]): T[] {
  return values.map(value => { h.values[key] = value; return read(); });
}

describe('number settings', () => {
  it('readTimeoutMs gives milliseconds, and 60s for an unset or unusable value', () => {
    expect(readEach('timeout', readTimeoutMs, [30, undefined, 0, -5, Infinity, NaN, 'soon']))
      .toEqual([30_000, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000]);
  });

  it("readTimeoutMs caps a huge value at Node's longest timer, which would otherwise fire at once", () => {
    expect(readEach('timeout', readTimeoutMs, [9_999_999])).toEqual([2_147_483_647]);
  });

  it('the commit counts are whole numbers, and their default for an unset or unusable value', () => {
    expect(readEach('initialCommitCount', readInitialCommitCount, [undefined, 500, 99.9, 0, -10, 'lots', Infinity]))
      .toEqual([200, 500, 99, 200, 200, 200, 200]);
    expect(readEach('loadMoreCommitCount', readLoadMoreCommitCount, [undefined, 25, 0, -1, 'lots', Infinity]))
      .toEqual([50, 25, 50, 50, 50, 50]);
  });

  it("readEditorTabSize reads VS Code's tab size, and 4 for an unset or unusable one", () => {
    expect(readEach('tabSize', readEditorTabSize, [undefined, 2, 0])).toEqual([4, 2, 4]);
  });
});

describe('choice and on/off settings', () => {
  it('take an allowed value, and their default for an unset or unknown one', () => {
    expect(readEach('graphStyle', readGraphStyle, [undefined, 'angular', 'rounded', 'zigzag', 42, null]))
      .toEqual(['rounded', 'angular', 'rounded', 'rounded', 'rounded', 'rounded']);
    expect(readEach('commitDetails.defaultTab', readCommitDetailsDefaultTab, [undefined, 'changes', 'diff']))
      .toEqual(['commit', 'changes', 'commit']);
    expect(readEach('commitDetails.layout', readCommitDetailsLayout, [undefined, 'combined', 'split']))
      .toEqual(['tabs', 'combined', 'tabs']);
    expect(readEach('graphSortOrder', readGraphSortOrder, [undefined, 'date', 'author-date', 'bogus']))
      .toEqual(['topological', 'date', 'author-date', 'topological']);
    expect(readEach('autoLoadHistory', readAutoLoadHistory, [undefined, true, false, 'no']))
      .toEqual([true, true, false, true]);
    expect(readEach('autoRefresh', readAutoRefresh, [undefined, false])).toEqual([true, false]);
  });

  it('readBranchBadgeBarWidth maps the thickness to a width in px', () => {
    expect(readEach('branchBadgeBarThickness', readBranchBadgeBarWidth, [undefined, 'medium', 'thick'])).toEqual([4, 6, 8]);
  });
});

describe('readAvatarMode', () => {
  it('defaults to online when unset', () => {
    expect(readAvatarMode()).toBe('online');
  });

  it('returns each valid mode', () => {
    for (const mode of ['online', 'local', 'off']) {
      h.values.avatars = mode;
      h.scopes.avatars = { globalValue: mode };
      expect(readAvatarMode()).toBe(mode);
    }
  });

  it('falls back to online for an unknown value', () => {
    h.values.avatars = 'gravatar';
    h.scopes.avatars = { globalValue: 'gravatar' };
    expect(readAvatarMode()).toBe('online');
  });

  it('maps the deprecated showAvatars: false to off while avatars is unset', () => {
    h.values.showAvatars = false;
    expect(readAvatarMode()).toBe('off');
  });

  it('ignores the deprecated showAvatars once avatars is set in any scope', () => {
    h.values.showAvatars = false;
    h.values.avatars = 'local';
    h.scopes.avatars = { workspaceValue: 'local' };
    expect(readAvatarMode()).toBe('local');
  });

  it('keeps the online default for showAvatars: true', () => {
    h.values.showAvatars = true;
    expect(readAvatarMode()).toBe('online');
  });
});

describe('readDateFormat', () => {
  it('defaults to absolute + default format with empty pattern and locale', () => {
    expect(readDateFormat()).toEqual({ type: 'absolute', format: 'default', pattern: '', locale: '' });
  });

  it('passes through relative type and custom format', () => {
    h.values.dateType = 'relative';
    h.values.dateFormat = 'custom';
    expect(readDateFormat()).toMatchObject({ type: 'relative', format: 'custom' });
  });

  it('falls back for unknown values', () => {
    h.values.dateType = 'iso';
    h.values.dateFormat = 'fancy';
    expect(readDateFormat()).toMatchObject({ type: 'absolute', format: 'default' });
  });

  it('trims the pattern and locale, ignoring non-strings', () => {
    h.values.dateFormatPattern = '  YYYY/MM/DD  ';
    h.values.dateLocale = ' en-CA ';
    expect(readDateFormat()).toMatchObject({ pattern: 'YYYY/MM/DD', locale: 'en-CA' });
    h.values.dateFormatPattern = 42;
    h.values.dateLocale = null;
    expect(readDateFormat()).toMatchObject({ pattern: '', locale: '' });
  });
});

describe('readModalDefaults', () => {
  it('falls back for a value the setting does not allow, as the webview does', () => {
    h.values = { 'defaults.reset.mode': 'nuke', 'defaults.pull.rebase': 'yes', 'defaults.push.force': 'force' };
    const out = readModalDefaults();
    expect(out.reset.mode).toBe('mixed');
    expect(out.pull.rebase).toBe(true);
    expect(out.push.force).toBe('force');
  });
});
