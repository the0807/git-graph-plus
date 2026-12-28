import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localRepoHost } from '../../../src/git/local-repo-host';
import { currentRepoHost, setRepoHostSource } from '../../../src/git/current-host';
import { AutoFetch, CHECK_MS } from '../auto-fetch';
import { TabVisibility, type TabSession } from '../sessions';
import { connectHost } from '../vscode';
import { replaceSettings } from '../vscode/config';
import { currentHost } from '../vscode/scope';

const PERIOD_MS = 180_000;
const logs: string[] = [];
let auto: AutoFetch;
let tabs: TabSession[];

/** A graph tab, as far as automatic fetches go. */
function tab(repoPath: string, hostId = 'local') {
  const fetch = vi.fn(async (_from: 'default' | 'all') => true);
  const visibility = new TabVisibility();
  const session = { graph: { repoPath, gitService: { fetchInBackground: fetch } }, scope: { host: { ...localRepoHost, id: hostId } }, visibility };
  tabs.push(session as unknown as TabSession);
  return { fetch, visibility, session };
}

const set = (settings: Record<string, unknown>) => replaceSettings(new Map(Object.entries(settings).map(([key, value]) => [`gitGraphPlus.${key}`, value])));
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  logs.length = 0;
  connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log: message => { logs.push(message); } });
  setRepoHostSource(currentHost);
  set({});
  tabs = [];
  auto = new AutoFetch({ all: () => tabs });
});
afterEach(() => {
  auto.dispose();
  setRepoHostSource(() => localRepoHost);
  vi.useRealTimers();
});

describe('AutoFetch', () => {
  it('fetches the default remote soon after a tab opens, then every 180 seconds, on the tab\'s machine', async () => {
    const { fetch } = tab('/repo', 'ssh:1');
    const machines: string[] = [];
    fetch.mockImplementation(async () => { machines.push(currentRepoHost().id); return true; });
    await pass(CHECK_MS);
    expect(fetch.mock.calls).toEqual([['default']]);
    await pass(PERIOD_MS - CHECK_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
    await pass(2 * CHECK_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(machines).toEqual(['ssh:1', 'ssh:1']);
  });

  it('follows the settings', async () => {
    set({ autoFetch: 'false' });
    const { fetch } = tab('/repo');
    await pass(PERIOD_MS);
    expect(fetch).not.toHaveBeenCalled();
    set({ autoFetch: 'all', autoFetchPeriod: 30 });
    await pass(60_000);
    expect(fetch.mock.calls).toEqual([['all'], ['all']]);
  });

  it('leaves a tab out of view alone, and fetches when it is back only if it is time', async () => {
    const first = tab('/repo');
    await pass(CHECK_MS);
    first.visibility.set(false);
    // Orca unloads the tab, so another session comes back.
    tabs.length = 0;
    const second = tab('/repo');
    await pass(CHECK_MS);
    expect(second.fetch).not.toHaveBeenCalled();
    second.visibility.set(false);
    await pass(2 * PERIOD_MS);
    expect(second.fetch).not.toHaveBeenCalled();
    second.visibility.set(true);
    await pass(CHECK_MS);
    expect(second.fetch).toHaveBeenCalledTimes(1);
  });

  it('fetches a repository shown in two tabs once, but one on each machine', async () => {
    const [one, two, other] = [tab('/repo'), tab('/repo'), tab('/repo', 'ssh:1')];
    await pass(CHECK_MS);
    expect([one, two, other].map(({ fetch }) => fetch.mock.calls.length)).toEqual([1, 0, 1]);
  });

  it('tries again at the next look when the user was using the network', async () => {
    const { fetch } = tab('/repo');
    fetch.mockResolvedValueOnce(false);
    await pass(2 * CHECK_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('waits longer after each failure, at most 15 minutes, until one works', async () => {
    const { fetch } = tab('/repo');
    const at: number[] = [];
    const started = Date.now();
    let offline = true;
    fetch.mockImplementation(async () => {
      at.push(Math.round((Date.now() - started - CHECK_MS) / 1000));
      if (offline) throw new Error('offline');
      return true;
    });
    await pass(2_160_000 + CHECK_MS);
    expect(at).toEqual([0, 360, 1080, 1980]);
    offline = false;
    await pass(900_000);
    expect(at.slice(4)).toEqual([2880, 3060]);
  });
});
