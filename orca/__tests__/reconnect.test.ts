import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, realpathSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { commit, initRepo, runGit } from '../../src/git/__tests__/integration/helpers';
import { MainPanel } from '../../src/panels/MainPanel';
import { Connection, type PluginBridge } from '../frame/connection';
import { fakeOrca } from '../worker/__tests__/fake-orca';
import activate from '../worker/main';
import type { Events } from '../worker/protocol';
import { text } from '../worker/strings';

// The graph tab's connection and the real worker together.

let root: string;
beforeEach(() => { root = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-reconnect-'))); });
afterEach(async () => {
  MainPanel.currentPanel?.panel.dispose();
  await vi.waitFor(() => rmSync(root, { recursive: true, force: true }), { timeout: 10_000, interval: 200 });
});

const waitFor = <T>(check: () => T) => vi.waitFor(check, { timeout: 20_000, interval: 50 });

it('after a restart stays in the repository the user switched to, and runs nothing in another', async () => {
  const parent = join(root, 'parent');
  const nested = join(parent, 'nested');
  for (const repo of [parent, nested]) {
    initRepo(repo);
    commit(repo, 'one');
    runGit(repo, ['tag', 'v1']);
  }

  const listeners: Partial<{ [K in keyof Events]: (payload: Events[K]) => void }> = {};
  const startWorker = async () => {
    const orca = fakeOrca([{ id: 'w1', path: parent, hostId: 'local' }]);
    const { post } = orca.api.panels;
    orca.api.panels.post = (event, payload, options) => {
      post(event, payload, options);
      const copy = JSON.parse(JSON.stringify(payload)) as never;
      setTimeout(() => listeners[event as keyof Events]?.(copy), 0);
    };
    await activate(orca.api);
    return orca;
  };
  let worker = await startWorker();
  const bridge: PluginBridge = {
    request: (name, input) => worker.request('p1', name, input),
    on: (event, handler) => { Object.assign(listeners, { [event]: handler }); },
  };
  const delivered: Array<{ type: string; payload?: { active?: string; repos?: unknown[]; message?: string } }> = [];
  const last = (type: string) => delivered.filter(m => m.type === type).at(-1);
  const connection = new Connection(bridge, { deliver: m => { delivered.push(m as { type: string }); }, onClosed: () => {}, onNotify: () => {}, isVisible: () => true });

  await connection.open(parent, 'en');
  await waitFor(() => expect(last('repoList')?.payload?.repos).toHaveLength(2));
  connection.send({ type: 'switchRepo', payload: { path: nested } } as { type: string });
  await waitFor(() => expect(last('repoList')?.payload?.active).toBe(nested));

  MainPanel.currentPanel?.panel.dispose();
  worker = await startWorker();
  delivered.length = 0;
  connection.send({ type: 'deleteTag', payload: { name: 'v1' } } as { type: string });
  await waitFor(() => expect(last('fullRefresh')).toBeDefined());
  expect(last('error')?.payload?.message).toBe(text('actionNotRun', 'en'));
  expect(MainPanel.currentPanel?.repoPath).toBe(nested);

  connection.send({ type: 'deleteTag', payload: { name: 'v1' } } as { type: string });
  await waitFor(() => expect(last('operationComplete')).toBeDefined());
  expect(runGit(parent, ['tag']).trim()).toBe('v1');
  expect(runGit(nested, ['tag']).trim()).toBe('');
});
