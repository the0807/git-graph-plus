import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import * as path from 'path';

// Every setting reads as unset, so each reader returns its default.
vi.mock('vscode', () => ({
  extensions: { all: [], getExtension: () => undefined },
  workspace: {
    getConfiguration: () => ({
      get: (_key: string, def: unknown) => def,
      inspect: () => ({}),
    }),
  },
}));

import { WEBVIEW_SETTINGS, changedWebviewSettings } from '../webview-settings';
import { setHostActions } from '../../host/host-actions';
import { vscodeHostActions } from '../../host/vscode-host-actions';

setHostActions(vscodeHostActions);

interface PackageJson {
  contributes: { configuration: Array<{ properties: Record<string, unknown> }> };
}

const pkg = JSON.parse(readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8')) as PackageJson;
const declared = new Set(pkg.contributes.configuration.flatMap(group => Object.keys(group.properties)));

describe('WEBVIEW_SETTINGS', () => {
  it('only listens to settings package.json or VS Code declares', () => {
    // `defaults` is an object setting whose sub-keys are declared one by one.
    const isDeclared = (key: string) => key === 'editor.tabSize' || declared.has(key) || [...declared].some(d => d.startsWith(`${key}.`));
    const undeclared = WEBVIEW_SETTINGS.flatMap(s => s.keys).filter(key => !isDeclared(key));
    expect(undeclared).toEqual([]);
  });

  it('builds a distinct message for each setting', () => {
    const types = WEBVIEW_SETTINGS.map(s => s.message().type);
    expect(new Set(types).size).toBe(types.length);
  });

  it('picks the settings a change touches, through any of their keys', () => {
    const touched = changedWebviewSettings(key => key === 'gitGraphPlus.showAvatars' || key === 'gitGraphPlus.dateLocale');
    expect(touched.map(s => s.message().type)).toEqual(['setAvatarMode', 'setDateFormat']);
    expect(changedWebviewSettings(() => false)).toEqual([]);
  });
});
