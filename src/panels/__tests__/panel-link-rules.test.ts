import { expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({ workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }) } }));

import type { GitService } from '../../git/git-service';
import type { ExtensionMessage } from '../../utils/message-bus';
import { PanelLinkRules } from '../panel-link-rules';

const remote = (name: string) => ({ name, fetchUrl: `https://github.com/o/${name}.git`, pushUrl: '' });

function setup() {
  const repo = { remotes: [remote('first')], mtime: 1, token: 1 };
  const remotes = vi.fn(async () => repo.remotes);
  const posted: string[] = [];
  const rules = new PanelLinkRules({
    gitService: { remotes, preferredRemote: async () => null, repoHost: { gitDirs: async () => ({ commonDir: '/r' }), stat: async () => ({ mtimeMs: repo.mtime }), path: { join: () => '' } } } as unknown as GitService,
    repoPath: '/r', get repoToken() { return repo.token; }, post: (msg: ExtensionMessage) => { posted.push(JSON.stringify(msg)); },
  });
  /** A refresh that has read `name`, after which `then` happens. */
  const refresh = (name: string | null, then = () => {}) => rules.around(async () => {
    then();
    return name === null ? null : { remotes: [remote(name)], preferredRemote: null };
  });
  return { repo, remotes, posted, rules, refresh };
}

it('takes the remotes a refresh has read once the config changed, else reads them', async () => {
  const { repo, remotes, posted, rules, refresh } = setup();
  await rules.post();
  expect(posted.at(-1)).toContain('/o/first/');
  await refresh('unchanged');
  expect(posted).toHaveLength(1);

  repo.mtime = 2;
  await refresh('known');
  await vi.waitFor(() => expect(posted.at(-1)).toContain('/o/known/'));
  expect(remotes).toHaveBeenCalledTimes(1);

  repo.mtime = 3;
  await refresh(null);
  await vi.waitFor(() => expect(posted).toHaveLength(3));
  expect(remotes).toHaveBeenCalledTimes(2);
});

it('posts again when the config changed after a refresh had read the remotes', async () => {
  const { repo, posted, rules, refresh } = setup();
  await rules.post();
  repo.mtime = 2;
  await refresh('old', () => { repo.mtime = 3; });
  await refresh('new');
  await vi.waitFor(() => expect(posted.at(-1)).toContain('/o/new/'));
});

it('leaves the rules to the new repository when the panel switched during the refresh', async () => {
  const { repo, posted, refresh } = setup();
  await refresh('left', () => { repo.token = 2; });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(posted).toEqual([]);
});

it('refreshes when the config cannot be read', async () => {
  const { rules } = setup();
  vi.spyOn(rules as unknown as { configMtime(): Promise<number> }, 'configMtime').mockRejectedValueOnce(new Error('gone'));
  const refresh = vi.fn(async () => null);
  await rules.around(refresh);
  expect(refresh).toHaveBeenCalled();
});
