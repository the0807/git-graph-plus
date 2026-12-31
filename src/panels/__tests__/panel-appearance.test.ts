import { describe, it, expect, vi, beforeEach } from 'vitest';

const V = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  themeKind: 2 as number | undefined,
  /** When set, each loadFileIconTheme call waits for the test to answer it. */
  iconLoads: null as Array<(theme: string) => void> | null,
}));

vi.mock('../../services/file-icon-theme', async (orig) => {
  const real = await orig<typeof import('../../services/file-icon-theme')>();
  return {
    ...real,
    loadFileIconTheme: (...args: Parameters<typeof real.loadFileIconTheme>) => {
      const loads = V.iconLoads;
      if (!loads) return real.loadFileIconTheme(...args);
      return new Promise(resolve => {
        loads.push(id => resolve({ theme: { id } as never, resourceRoot: `/themes/${id}` }));
      });
    },
  };
});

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

function makeAppearance(allowed: string[] = []) {
  const posted: ExtensionMessage[] = [];
  let options: { localResourceRoots?: Array<{ fsPath: string }> } = { localResourceRoots: allowed.map(fsPath => ({ fsPath })) };
  const optionsSet = vi.fn();
  const webview = {
    get options() { return options; },
    set options(next) { optionsSet(next); options = next; },
    asWebviewUri: (u: unknown) => u,
  };
  const appearance = new PanelAppearance({
    post: msg => { posted.push(msg); },
    webview: webview as never,
    extensionUri: { fsPath: '/nonexistent-extension' } as never,
    baseResourceRoots: () => [{ fsPath: '/base' }, { fsPath: '/themes/new' }] as never,
  });
  return { appearance, posted, optionsSet };
}

beforeEach(() => {
  V.config = {};
  V.themeKind = 2;
  V.iconLoads = null;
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

describe('PanelAppearance.postFileIconTheme', () => {
  it('applies only the newest of two overlapping loads', async () => {
    V.iconLoads = [];
    const { appearance, posted } = makeAppearance();
    const first = appearance.postFileIconTheme();
    const second = appearance.postFileIconTheme();
    V.iconLoads[1]('new');
    await second;
    V.iconLoads[0]('old');
    await first;
    const themes = posted.filter(m => m.type === 'setFileIconTheme').map(m => (m.payload as unknown as { theme: { id: string } }).theme.id);
    expect(themes).toEqual(['new']);
  });

  // Assigning the options reloads the webview: on a panel's first load that
  // dropped the log reply and left the graph on "Loading commits".
  it('leaves the webview options alone when the theme folder is already allowed', async () => {
    V.iconLoads = [];
    const { appearance, posted, optionsSet } = makeAppearance(['/base', '/themes/new']);
    const load = appearance.postFileIconTheme();
    V.iconLoads[0]('new');
    await load;
    expect(optionsSet).not.toHaveBeenCalled();
    expect(posted.some(m => m.type === 'setFileIconTheme')).toBe(true);
  });

  it('allows the folder of a theme picked after the panel opened', async () => {
    V.iconLoads = [];
    const { appearance, optionsSet } = makeAppearance(['/base', '/themes/old']);
    const load = appearance.postFileIconTheme();
    V.iconLoads[0]('new');
    await load;
    expect(optionsSet).toHaveBeenCalledWith({ localResourceRoots: [{ fsPath: '/base' }, { fsPath: '/themes/new' }] });
  });
});

describe('PanelAppearance.postSyntaxTheme', () => {
  it('sends a theme once, and again to a webview that starts afresh', async () => {
    const { appearance, posted } = makeAppearance();
    await appearance.postSyntaxTheme();
    await appearance.postSyntaxTheme();
    expect(posted).toHaveLength(1);
    appearance.onWebviewReady();
    await appearance.postSyntaxTheme();
    expect(posted).toHaveLength(2);
  });
});

describe('PanelAppearance.postGrammar', () => {
  it('answers with the request id and no registrations for an unknown language', async () => {
    const { appearance, posted } = makeAppearance();
    await appearance.postGrammar('r1', 'no-such-language');
    expect(posted[0]).toEqual({ type: 'grammarData', payload: { requestId: 'r1', languageId: 'no-such-language', registrations: null } });
  });
});
