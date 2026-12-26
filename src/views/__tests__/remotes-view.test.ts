import { describe, it, expect, vi } from 'vitest';
import { RemotesViewProvider } from '../remotes-view';
import { branch, mockSvc } from './view-fixtures';

vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock());

describe('RemotesViewProvider', () => {
  it('lists remotes, then their branches sorted with main/master first', async () => {
    const svc = mockSvc({
      remotes: [{ name: 'origin', fetchUrl: 'f', pushUrl: 'p' }],
      branches: [
        branch('origin/zeta', { remote: 'origin' }),
        branch('origin/main', { remote: 'origin' }),
      ],
    });
    const p = new RemotesViewProvider(svc);
    const [remote] = await p.getChildren();
    expect(remote.label).toBe('origin');
    expect(remote.contextValue).toBe('remote');
    const branches = await p.getChildren(remote);
    expect(branches.map(b => b.label)).toEqual(['main', 'zeta']);
    expect(branches[0].contextValue).toBe('remote-branch');
  });

  it('shows the address of a remote without the login it carries', async () => {
    const url = 'https://me:secret@github.com/o/r.git';
    const [remote] = await new RemotesViewProvider(mockSvc({ remotes: [{ name: 'origin', fetchUrl: url, pushUrl: url }] })).getChildren();
    expect(remote.description).toBe('github.com/o/r');
    expect(remote.tooltip).toBe('Fetch: https://***@github.com/o/r.git\nPush: https://***@github.com/o/r.git');
  });

  it('tells the branches of a GitLab remote apart, whose menu creates a merge request', async () => {
    const p = new RemotesViewProvider(mockSvc({
      remotes: [{ name: 'origin', fetchUrl: 'git@gitlab.com:o/r.git', pushUrl: 'p' }],
      branches: [branch('origin/main', { remote: 'origin' })],
    }));
    const [remote] = await p.getChildren();
    expect((await p.getChildren(remote))[0].contextValue).toBe('remote-branch-mr');
  });

  it('groups remote branches into folders by "/", like the Branches view', async () => {
    const svc = mockSvc({
      remotes: [{ name: 'origin', fetchUrl: 'f', pushUrl: 'p' }, { name: 'up/stream', fetchUrl: 'f', pushUrl: 'p' }],
      branches: [
        branch('origin/feature/zeta', { remote: 'origin' }),
        branch('origin/feature/deep/a', { remote: 'origin' }),
        branch('origin/Bugfix/x', { remote: 'origin' }),
        branch('origin/main', { remote: 'origin' }),
        branch('origin/dev', { remote: 'origin' }),
        branch('origin/alpha', { remote: 'origin' }),
        branch('up/stream/release/1.0', { remote: 'up/stream' }),
      ],
    });
    const p = new RemotesViewProvider(svc);
    const [origin, upstream] = await p.getChildren();
    const top = await p.getChildren(origin);
    // Branches first (primary names on top, as in the Branches view), then
    // folders, each sorted case-insensitively.
    expect(top.map(i => i.label)).toEqual(['dev', 'main', 'alpha', 'Bugfix', 'feature']);
    expect(top[3].contextValue).toBe('remote-branch-folder');
    const feature = await p.getChildren(top[4]);
    expect(feature.map(i => i.label)).toEqual(['zeta', 'deep']);
    expect(feature[0].contextValue).toBe('remote-branch');
    expect(feature[0].tooltip).toBe('origin/feature/zeta');
    expect((await p.getChildren(feature[1])).map(i => i.label)).toEqual(['a']);
    // A remote name with a slash is not split into folders itself.
    const up = await p.getChildren(upstream);
    expect(up.map(i => i.label)).toEqual(['release']);
    expect((await p.getChildren(up[0])).map(i => i.label)).toEqual(['1.0']);
  });

  it('caches per-remote branch lookups', async () => {
    const svc = mockSvc({
      remotes: [{ name: 'origin', fetchUrl: 'f', pushUrl: 'p' }],
      branches: [branch('origin/main', { remote: 'origin' })],
    });
    const p = new RemotesViewProvider(svc);
    const [remote] = await p.getChildren();
    await p.getChildren(remote);
    await p.getChildren(remote);
    // branches() called once for the first expansion, then served from cache.
    expect(svc.branches).toHaveBeenCalledTimes(1);
  });

  it("lists an expanded remote's branches from what the graph panel read, without asking git again", async () => {
    const svc = mockSvc({ remotes: [], branches: [] });
    const p = new RemotesViewProvider(svc);
    const remote = { name: 'origin', fetchUrl: 'f', pushUrl: 'p' };
    p.show({
      head: { detached: false, hash: 'h' },
      branches: [branch('main'), branch('origin/dev', { remote: 'origin' })],
      remotes: [remote], tags: [], stashes: [], worktrees: [],
    });

    const [origin] = await p.getChildren();
    expect((await p.getChildren(origin)).map(b => b.label)).toEqual(['dev']);
    expect(svc.branches).not.toHaveBeenCalled();
  });
});
