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

describe('readTimeoutMs', () => {
  // Back-compat alias so the existing timeout cases below read naturally.
  const setTimeout = (v: unknown) => { h.values.timeout = v; };

  beforeEach(() => {
    h.values = {};
  });

  it('converts a positive seconds value to milliseconds', () => {
    setTimeout(30);
    expect(readTimeoutMs()).toBe(30_000);
  });

  it("caps a huge value at Node's longest timer, which would otherwise fire at once", () => {
    setTimeout(9_999_999);
    expect(readTimeoutMs()).toBe(2_147_483_647);
  });

  it('falls back to 60s when the setting is unset (uses the default of 60)', () => {
    setTimeout(undefined);
    expect(readTimeoutMs()).toBe(60_000);
  });

  it('falls back to 60s for a zero or negative value', () => {
    setTimeout(0);
    expect(readTimeoutMs()).toBe(60_000);
    setTimeout(-5);
    expect(readTimeoutMs()).toBe(60_000);
  });

  it('falls back to 60s for a non-finite value', () => {
    setTimeout(Infinity);
    expect(readTimeoutMs()).toBe(60_000);
    setTimeout(NaN);
    expect(readTimeoutMs()).toBe(60_000);
  });

  it('falls back to 60s for a non-number value', () => {
    setTimeout('soon');
    expect(readTimeoutMs()).toBe(60_000);
  });
});

describe('readInitialCommitCount', () => {
  beforeEach(() => { h.values = {}; });

  it('defaults to 200 when unset', () => {
    expect(readInitialCommitCount()).toBe(200);
  });

  it('returns a positive integer value as-is', () => {
    h.values.initialCommitCount = 500;
    expect(readInitialCommitCount()).toBe(500);
  });

  it('floors a fractional value', () => {
    h.values.initialCommitCount = 99.9;
    expect(readInitialCommitCount()).toBe(99);
  });

  it('falls back to 200 for zero, negative, or non-number values', () => {
    h.values.initialCommitCount = 0;
    expect(readInitialCommitCount()).toBe(200);
    h.values.initialCommitCount = -10;
    expect(readInitialCommitCount()).toBe(200);
    h.values.initialCommitCount = 'lots';
    expect(readInitialCommitCount()).toBe(200);
  });
});

describe('readLoadMoreCommitCount', () => {
  beforeEach(() => { h.values = {}; });

  it('defaults to 50 when unset', () => {
    expect(readLoadMoreCommitCount()).toBe(50);
  });

  it('returns a positive integer value as-is', () => {
    h.values.loadMoreCommitCount = 25;
    expect(readLoadMoreCommitCount()).toBe(25);
  });

  it('falls back to 50 for zero, negative, or non-finite values', () => {
    h.values.loadMoreCommitCount = 0;
    expect(readLoadMoreCommitCount()).toBe(50);
    h.values.loadMoreCommitCount = -1;
    expect(readLoadMoreCommitCount()).toBe(50);
    h.values.loadMoreCommitCount = Infinity;
    expect(readLoadMoreCommitCount()).toBe(50);
  });
});

describe('readGraphStyle', () => {
  beforeEach(() => { h.values = {}; });

  it('defaults to rounded when unset', () => {
    expect(readGraphStyle()).toBe('rounded');
  });

  it('returns angular when configured', () => {
    h.values.graphStyle = 'angular';
    expect(readGraphStyle()).toBe('angular');
  });

  it('returns rounded when explicitly configured', () => {
    h.values.graphStyle = 'rounded';
    expect(readGraphStyle()).toBe('rounded');
  });

  it('falls back to rounded for unknown or non-string values', () => {
    h.values.graphStyle = 'zigzag';
    expect(readGraphStyle()).toBe('rounded');
    h.values.graphStyle = 42;
    expect(readGraphStyle()).toBe('rounded');
    h.values.graphStyle = null;
    expect(readGraphStyle()).toBe('rounded');
  });
});

describe('readAutoLoadHistory', () => {
  beforeEach(() => { h.values = {}; });

  it('defaults to true when unset', () => {
    expect(readAutoLoadHistory()).toBe(true);
  });

  it('returns true when explicitly enabled', () => {
    h.values.autoLoadHistory = true;
    expect(readAutoLoadHistory()).toBe(true);
  });

  it('returns false when explicitly disabled', () => {
    h.values.autoLoadHistory = false;
    expect(readAutoLoadHistory()).toBe(false);
  });

  it('falls back to the default (true) for a non-boolean value', () => {
    h.values.autoLoadHistory = 'no';
    expect(readAutoLoadHistory()).toBe(true);
  });
});

describe('readCommitDetailsDefaultTab', () => {
  beforeEach(() => { h.values = {}; });

  it('defaults to commit when unset', () => {
    expect(readCommitDetailsDefaultTab()).toBe('commit');
  });

  it('returns changes when configured', () => {
    h.values['commitDetails.defaultTab'] = 'changes';
    expect(readCommitDetailsDefaultTab()).toBe('changes');
  });

  it('falls back to commit for an unknown value', () => {
    h.values['commitDetails.defaultTab'] = 'diff';
    expect(readCommitDetailsDefaultTab()).toBe('commit');
  });
});

describe('readCommitDetailsLayout', () => {
  beforeEach(() => { h.values = {}; });

  it('defaults to tabs when unset', () => {
    expect(readCommitDetailsLayout()).toBe('tabs');
  });

  it('returns combined when configured', () => {
    h.values['commitDetails.layout'] = 'combined';
    expect(readCommitDetailsLayout()).toBe('combined');
  });

  it('falls back to tabs for an unknown value', () => {
    h.values['commitDetails.layout'] = 'split';
    expect(readCommitDetailsLayout()).toBe('tabs');
  });
});

describe('readAvatarMode', () => {
  beforeEach(() => { h.values = {}; h.scopes = {}; });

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
  beforeEach(() => { h.values = {}; });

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

describe('readAutoRefresh / readGraphSortOrder / readBranchBadgeBarWidth', () => {
  beforeEach(() => { h.values = {}; });

  it('auto-refresh defaults on and follows the setting', () => {
    expect(readAutoRefresh()).toBe(true);
    h.values.autoRefresh = false;
    expect(readAutoRefresh()).toBe(false);
  });

  it('sort order accepts known values and falls back to topological', () => {
    expect(readGraphSortOrder()).toBe('topological');
    h.values.graphSortOrder = 'date';
    expect(readGraphSortOrder()).toBe('date');
    h.values.graphSortOrder = 'author-date';
    expect(readGraphSortOrder()).toBe('author-date');
    h.values.graphSortOrder = 'bogus';
    expect(readGraphSortOrder()).toBe('topological');
  });

  it('maps badge bar thickness to a width in px', () => {
    expect(readBranchBadgeBarWidth()).toBe(4);
    h.values.branchBadgeBarThickness = 'medium';
    expect(readBranchBadgeBarWidth()).toBe(6);
    h.values.branchBadgeBarThickness = 'thick';
    expect(readBranchBadgeBarWidth()).toBe(8);
  });
});

describe('readEditorTabSize', () => {
  beforeEach(() => { h.values = {}; });

  it("reads VS Code's tab size, and 4 for an unset or unusable one", () => {
    expect(readEditorTabSize()).toBe(4);
    h.values.tabSize = 2;
    expect(readEditorTabSize()).toBe(2);
    h.values.tabSize = 0;
    expect(readEditorTabSize()).toBe(4);
  });
});

describe('readModalDefaults', () => {
  beforeEach(() => { h.values = {}; });

  it('falls back for a value the setting does not allow, as the webview does', () => {
    h.values = { 'defaults.reset.mode': 'nuke', 'defaults.pull.rebase': 'yes', 'defaults.push.force': 'force' };
    const out = readModalDefaults();
    expect(out.reset.mode).toBe('mixed');
    expect(out.pull.rebase).toBe(true);
    expect(out.push.force).toBe('force');
  });
});
