import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { join } from 'path';
import { GitService } from '../../git-service';
import { commit, createTempRepo, head, runGit, type TempRepo } from './helpers';

describe('GitService integration — tags that differ from a remote', () => {
  let repo: TempRepo;
  let remotes: Record<'origin' | 'fork', TempRepo>;
  let svc: GitService;
  let mine: string;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    mine = commit(repo.path, 'mine', { 'a.txt': 'a\n' });
    remotes = { origin: createTempRepo({ bare: true }), fork: createTempRepo({ bare: true }) };
    for (const [name, { path }] of Object.entries(remotes)) {
      runGit(repo.path, ['remote', 'add', name, path]);
      runGit(repo.path, ['push', '-q', name, 'main']);
    }
  });
  afterEach(() => { repo.cleanup(); Object.values(remotes).forEach(r => r.cleanup()); });

  /** Tags a commit made on the remote, which isn't here yet. */
  const tagThere = (remote: 'origin' | 'fork', tag: string, subject: string, annotated = false) => {
    const { path } = remotes[remote];
    const hash = runGit(path, ['commit-tree', 'main^{tree}', '-m', subject]).trim();
    runGit(path, ['tag', '-f', ...(annotated ? ['-a', '-m', 'release'] : []), tag, hash]);
    return { hash, oid: runGit(path, ['rev-parse', `refs/tags/${tag}`]).trim() };
  };
  const refs = () => runGit(repo.path, ['for-each-ref', '--format=%(refname) %(objectname)']);

  it('finds them with both commits, per remote, and changes no ref', async () => {
    for (const tag of ['nightly', 'v1', 'same', 'local-only']) runGit(repo.path, ['tag', tag]);
    runGit(repo.path, ['push', '-q', 'origin', 'same']);
    const nightly = tagThere('origin', 'nightly', 'new build');
    const forked = tagThere('fork', 'nightly', 'their build');
    const v1 = tagThere('origin', 'v1', 'release 1', true);
    tagThere('origin', 'remote-only', 'x');
    const before = refs();
    const clashes = await svc.tagClashes();
    expect(clashes.map(c => [c.name, c.local.oid, c.local.commit?.subject, c.remotes.map(r => [r.remote, r.oid, r.commit?.hash, r.commit?.subject])])).toEqual([
      ['nightly', mine, 'mine', [['fork', forked.oid, forked.hash, 'their build'], ['origin', nightly.oid, nightly.hash, 'new build']]],
      ['v1', mine, 'mine', [['origin', v1.oid, v1.hash, 'release 1']]],
    ]);
    expect(v1.oid).not.toBe(v1.hash);
    expect(refs()).toBe(before);
    expect((await svc.tagClashes('fork')).map(c => c.name)).toEqual(['nightly']);
  });

  it('knows which tags each remote has on the same object, and which remote did not answer', async () => {
    expect(await svc.tagsOnRemotes(['origin'])).toEqual({ compared: [], remotes: [] });
    for (const tag of ['moved', 'mine', 'both']) runGit(repo.path, ['tag', tag]);
    runGit(repo.path, ['tag', '-a', '-m', 'release', 'v1']);
    runGit(repo.path, ['push', '-q', 'origin', 'v1', 'both']);
    runGit(repo.path, ['push', '-q', 'fork', 'both']);
    tagThere('origin', 'moved', 'another build');
    tagThere('origin', 'remote-only', 'x');
    runGit(repo.path, ['remote', 'add', 'gone', join(repo.path, 'missing')]);
    const { compared, remotes: on } = await svc.tagsOnRemotes(['origin', 'fork', 'gone']);
    expect(compared).toEqual(['both', 'mine', 'moved', 'v1']);
    expect(Object.fromEntries(on.map(r => [r.remote, r.tags]))).toEqual({ origin: ['both', 'v1'], fork: ['both'], gone: null });
  });

  it('leaves out a remote whose config says --no-tags', async () => {
    runGit(repo.path, ['tag', 'nightly']);
    tagThere('fork', 'nightly', 'theirs');
    runGit(repo.path, ['config', 'remote.fork.tagOpt', '--no-tags']);
    expect(await svc.tagClashes()).toEqual([]);
  });

  it('fails when a remote could not be read, unless another has one', async () => {
    runGit(repo.path, ['tag', 'nightly']);
    runGit(repo.path, ['remote', 'add', 'gone', join(repo.path, 'missing')]);
    await expect(svc.tagClashes()).rejects.toThrow('missing');
    tagThere('origin', 'nightly', 'new build');
    expect((await svc.tagClashes()).map(c => c.name)).toEqual(['nightly']);
  });

  it('replaces the picked tags, after which the fetch has none to leave alone', async () => {
    runGit(repo.path, ['tag', 'nightly']);
    runGit(repo.path, ['tag', 'v1']);
    tagThere('origin', 'nightly', 'new build');
    const v1 = tagThere('origin', 'v1', 'release 1', true);
    const picks = (await svc.tagClashes('origin')).map(c => ({ name: c.name, from: c.local.oid, to: c.remotes[0].oid }));
    await svc.replaceTags(picks);
    expect(runGit(repo.path, ['rev-parse', 'refs/tags/v1']).trim()).toBe(v1.oid);
    expect(await svc.fetch('origin')).toEqual({ keptTags: [] });
  });

  it('replaces none when one was moved meanwhile, and refuses what is not a tag and its objects', async () => {
    runGit(repo.path, ['tag', 'nightly']);
    runGit(repo.path, ['tag', 'v1']);
    tagThere('origin', 'nightly', 'new build');
    tagThere('origin', 'v1', 'release 1');
    const picks = (await svc.tagClashes('origin')).map(c => ({ name: c.name, from: c.local.oid, to: c.remotes[0].oid }));
    commit(repo.path, 'later', { 'a.txt': 'b\n' });
    runGit(repo.path, ['tag', '-f', 'v1']);
    const before = refs();
    await expect(svc.replaceTags(picks)).rejects.toThrow();
    const to = head(repo.path);
    for (const bad of [{ name: 'x\0delete refs/heads/main', from: mine, to }, { name: '', from: mine, to }, { name: 'v1', from: mine, to: 'main' }]) {
      await expect(svc.replaceTags([bad]), JSON.stringify(bad)).rejects.toThrow('Invalid tag');
    }
    expect(refs()).toBe(before);
  });
});
