import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readBranchColorsSetting, readInitialCommitCount } from '../../../src/utils/config';
import type { JsonValue } from '../orca-api';
import { connectSettings } from '../settings';
import { connectHost, workspace } from '../vscode';
import { replaceSettings } from '../vscode/config';
import { fakeOrca } from './fake-orca';

const config = () => workspace.getConfiguration('gitGraphPlus');

beforeEach(() => {
  connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log: () => {} });
  replaceSettings(new Map());
});

async function connect(settings: Record<string, JsonValue>) {
  const orca = fakeOrca([], {}, settings);
  const onInvalid = vi.fn();
  const link = await connectSettings(orca.api.settings, onInvalid);
  return { orca, onInvalid, link };
}

describe('connectSettings', () => {
  it('gives the shared code the values set in Orca, and defaults for the rest', async () => {
    await connect({ initialCommitCount: 500 });
    expect(readInitialCommitCount()).toBe(500);
    expect(config().get('loadMoreCommitCount')).toBe(50);
  });

  it('reads JSON text as a list or map', async () => {
    const { onInvalid, link } = await connect({
      graphColors: '["#ff0000"]', repoLinkHosts: '{ "lab.company.com": "gitlab" }', branchColors: '[{ "pattern": "^main$", "color": "#fff" }]', commitMessageLinks: '  ',
    });
    expect(config().get('graphColors')).toEqual(['#ff0000']);
    expect(config().get('repoLinkHosts')).toEqual({ 'lab.company.com': 'gitlab' });
    expect(readBranchColorsSetting()).toEqual([{ pattern: '^main$', color: '#fff' }]);
    expect(config().get('commitMessageLinks')).toEqual([]);
    expect(onInvalid).not.toHaveBeenCalled();
    expect([...link.invalid]).toEqual([]);
  });

  it.each([
    ['graphColors', '["#ff'], ['graphColors', '"#ff0000"'], ['graphColors', '[1]'],
    ['commitMessageLinks', '{ "pattern": "a", "url": "b" }'], ['branchColors', '["main"]'], ['repoLinkHosts', '["a"]'], ['repoLinkHosts', 'null'],
  ])('keeps the default when %s is %s, and says so once', async (key, value) => {
    const { orca, onInvalid, link } = await connect({ [key]: value });
    expect(config().get(key)).toEqual(key === 'repoLinkHosts' ? {} : []);
    expect(link.invalid.has(key as never)).toBe(true);
    await orca.changeSetting('timeout', 30);
    expect(onInvalid.mock.calls).toEqual([[key, null]]);
    await orca.changeSetting(key, '');
    expect([...link.invalid]).toEqual([]);
    await orca.changeSetting(key, value);
    expect(onInvalid).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['graphColors', '["#ff0000", "red"]', '"red"'],
    ['branchColors', '[{ "patern": "^main$", "color": "#fff" }]', '{"patern":"^main$","color":"#fff"}'],
    ['branchColors', '[{ "pattern": "(", "color": "#fff" }]', '{"pattern":"(","color":"#fff"}'],
    ['commitMessageLinks', '[{ "pattern": "a" }]', '{"pattern":"a"}'],
    ['repoLinkHosts', '{ "a.com": "gitlab", "b.com": "gitea" }', '"b.com": "gitea"'],
  ])('uses the rest of %s in %s, and names the entry it cannot use', async (key, value, entry) => {
    const { onInvalid, link } = await connect({ [key]: value });
    expect(config().get(key)).toEqual(JSON.parse(value));
    expect(onInvalid.mock.calls).toEqual([[key, entry]]);
    expect([...link.invalid]).toEqual([[key, entry]]);
  });

  it('tells of the settings that changed, and only those', async () => {
    const { orca } = await connect({ timeout: 60, graphColors: '["#fff"]' });
    const seen: string[] = [];
    const watched = ['graphStyle', 'timeout', 'graphColors'];
    const subscription = workspace.onDidChangeConfiguration(e => {
      seen.push(...watched.filter(key => e.affectsConfiguration(`gitGraphPlus.${key}`)));
    });
    await orca.changeSetting('graphStyle', 'angular');
    await orca.changeSetting('graphColors', '[ "#fff" ]');
    subscription.dispose();
    expect(seen).toEqual(['graphStyle']);
  });

  it('applies the newest values when reads overlap', async () => {
    const { orca } = await connect({});
    const read = orca.api.settings.get;
    let finishOld!: () => void;
    orca.api.settings.get = () => new Promise(resolve => { finishOld = () => resolve({ timeout: 1 }); });
    const old = orca.changeSetting('timeout', 1);
    orca.api.settings.get = read;
    await orca.changeSetting('timeout', 2);
    finishOld();
    await old;
    expect(config().get('timeout')).toBe(2);
  });

  it('saves a change the graph makes, and passes on why it could not', async () => {
    const { orca } = await connect({});
    await config().update('showReflogCommits', true);
    expect(orca.settings.get('showReflogCommits')).toBe(true);
    expect(config().get('showReflogCommits')).toBe(true);
    orca.api.settings.set = async () => { throw new Error('disk full'); };
    await expect(config().update('showReflogCommits', false)).rejects.toThrow('disk full');
    expect(config().get('showReflogCommits')).toBe(true);
  });

  it('uses the defaults when the settings cannot be read', async () => {
    const orca = fakeOrca([], {}, { timeout: 5 });
    orca.api.settings.get = async () => { throw new Error('denied'); };
    await connectSettings(orca.api.settings, () => {});
    expect(config().get('timeout')).toBe(60);
  });
});
