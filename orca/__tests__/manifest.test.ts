import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';
import nls from '../../package.nls.json';
import pkg from '../../package.json';
import { createManifest } from '../manifest.mjs';

describe('createManifest', () => {
  const manifest = createManifest(pkg, nls);
  const [{ icon: panelIcon }] = manifest.contributes.panels;

  it('takes version, license and repository from package.json', () => {
    expect(createManifest({ ...pkg, version: '9.8.7', license: 'MIT' }, nls)).toMatchObject({
      version: '9.8.7', license: 'MIT', repository: 'https://github.com/the0807/git-graph-plus',
    });
  });

  it('gives the panel the icon of the extension, in the form Orca takes', () => {
    expect(readFileSync(resolve(__dirname, '../../resources/icon.svg'), 'utf8')).toContain(` d="${panelIcon.path}"`);
    expect(panelIcon).toMatchObject({ viewBox: '0 0 16 16', mode: 'fill' });
    // Orca's limits (its plugin-panel-path-icon.ts): beyond them it shows a puzzle piece.
    expect(panelIcon.path.length).toBeLessThanOrEqual(4096);
    expect(panelIcon.path).toMatch(/^M[MmLlHhVvCcSsQqTtAaZz0-9 \t\r\n\f,.+\-eE]*$/);
  });

  it('declares the sidebar panel, the graph editor, the open command and an icon-only status item', () => {
    expect(manifest).toMatchObject({
      manifestVersion: 2, id: 'git-graph-plus', name: 'Git Graph Plus', engines: { orca: '>=1.4.318' },
      execution: 'trusted-worker', pluginApi: 1, main: 'worker.mjs', icon: 'icon.png',
      capabilities: [{ kind: 'workspace:read' }, { kind: 'workspace:write' }, { kind: 'storage:own' }, { kind: 'settings:own' }],
    });
    expect(manifest.contributes.settings).toHaveLength(64);
    expect(manifest.contributes.commands).toEqual([{ id: 'open', title: 'Git Graph+: Open', when: 'workspace' }]);
    expect(manifest.contributes.statusBarItems).toEqual([{ id: 'open', icon: 'branch', tooltip: 'Git Graph+', command: 'open' }]);
    expect(manifest.contributes.panels).toEqual([{ id: 'sidebar', title: 'Git Graph+', icon: panelIcon, entry: 'sidebar/index.html', ui: 'html', whenHidden: 'close' }]);
    expect(manifest.contributes.customEditors).toEqual([{
      id: 'graph', title: 'Git Graph+', extensions: ['.gitgraphplus'], entry: 'frame/index.html', frame: 'isolated', icon: 'tab-icon.png',
    }]);
  });
});
