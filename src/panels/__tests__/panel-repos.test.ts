import { afterEach, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({ workspace: { workspaceFolders: [] } }));
vi.mock('../../services/vscode-git-bridge', () => ({ getBuiltinGitApi: async () => null }));

import { RepoDiscoveryService } from '../../services/repo-discovery';
import { PanelRepos, type ReposHost } from '../panel-repos';

afterEach(() => { vi.restoreAllMocks(); });

it('names the repository on screen when the first scan fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(RepoDiscoveryService, 'discoverRepos').mockRejectedValue(new Error('EMFILE'));
  const post = vi.fn<ReposHost['post']>();
  const repos = new PanelRepos({ repoPath: '/work/app', repoToken: 1, disposed: false, post, swapRepo: vi.fn(), refreshAll: async () => {} });
  await repos.send();
  expect(post.mock.calls.map(([msg]) => msg)).toEqual([
    { type: 'repoList', payload: { repos: [{ path: '/work/app', name: 'app', type: 'root' }], active: '/work/app' } },
  ]);
  // The list it has by now stays.
  await repos.send();
  expect(post).toHaveBeenCalledTimes(1);
});
