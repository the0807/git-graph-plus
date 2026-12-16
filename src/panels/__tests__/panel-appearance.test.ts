import { describe, it, expect, vi, beforeEach } from 'vitest';

const V = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  themeKind: 2 as number | undefined,
}));

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: (section?: string) => ({
      get: (key: string, def?: unknown) => {
        const full = section ? `${section}.${key}` : key;
        return full in V.config ? V.config[full] : def;
      },
    }),
  },
  window: {
    get activeColorTheme() { return V.themeKind === undefined ? undefined : { kind: V.themeKind }; },
  },
  extensions: { all: [] },
  Uri: { file: (p: string) => ({ fsPath: p }) },
}));

import { PanelAppearance, colorThemeKind } from '../panel-appearance';
import type { ExtensionMessage } from '../../utils/message-bus';

function makeAppearance() {
  const posted: ExtensionMessage[] = [];
  const appearance = new PanelAppearance({
    post: msg => { posted.push(msg); },
    webview: { options: {}, asWebviewUri: (u: unknown) => u } as never,
    extensionUri: { fsPath: '/nonexistent-extension' } as never,
    baseResourceRoots: () => [],
  });
  return { appearance, posted };
}

beforeEach(() => {
  V.config = {};
  V.themeKind = 2;
});

describe('colorThemeKind', () => {
  it.each([
    [1, 'light'],
    [2, 'dark'],
    [3, 'highContrast'],
    [4, 'highContrastLight'],
    [undefined, 'dark'],
  ])('maps kind %s to %s', (kind, expected) => {
    V.themeKind = kind;
    expect(colorThemeKind()).toBe(expected);
  });
});

describe('PanelAppearance.postTreeSettings', () => {
  it('clamps the indent to 4..40 like VS Code', () => {
    const { appearance, posted } = makeAppearance();
    V.config['workbench.tree.indent'] = 100;
    appearance.postTreeSettings();
    V.config['workbench.tree.indent'] = 1;
    appearance.postTreeSettings();
    expect(posted.map(m => (m as { payload: { indent: number } }).payload.indent)).toEqual([40, 4]);
  });

  it('falls back to onHover for an unknown guides value', () => {
    const { appearance, posted } = makeAppearance();
    V.config['workbench.tree.renderIndentGuides'] = 'sometimes';
    appearance.postTreeSettings();
    expect(posted[0]).toEqual({ type: 'setTreeSettings', payload: { indent: 8, renderIndentGuides: 'onHover' } });
  });
});

describe('PanelAppearance.postFileIconKind', () => {
  it('sends no theme before one loaded, with the current kind', () => {
    const { appearance, posted } = makeAppearance();
    V.themeKind = 1;
    appearance.postFileIconKind();
    expect(posted[0]).toEqual({ type: 'setFileIconTheme', payload: { theme: null, kind: 'light' } });
  });
});

describe('PanelAppearance.postGrammar', () => {
  it('answers with the request id and no registrations for an unknown language', async () => {
    const { appearance, posted } = makeAppearance();
    await appearance.postGrammar('r1', 'no-such-language');
    expect(posted[0]).toEqual({ type: 'grammarData', payload: { requestId: 'r1', languageId: 'no-such-language', registrations: null } });
  });
});
