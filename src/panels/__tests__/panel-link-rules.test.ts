import { expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({ workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }) } }));

import type { GitService } from '../../git/git-service';
import type { ExtensionMessage } from '../../utils/message-bus';
import { PanelLinkRules } from '../panel-link-rules';

const remote = (name: string) => ({ name, fetchUrl: `https://github.com/o/${name}.git`, pushUrl: '' });

it('takes the remotes a refresh has just read, else reads them', async () => {
  const remotes = vi.fn(async () => [remote('asked')]);
  const posted: ExtensionMessage[] = [];
  const rules = new PanelLinkRules({
    gitService: { remotes, preferredRemote: async () => null, repoHost: { gitDirs: async () => ({ commonDir: '/r' }), stat: async () => ({ mtimeMs: 1 }), path: { join: () => '' } } } as unknown as GitService,
    repoPath: '/r', repoToken: 1, post: msg => { posted.push(msg); },
  });
  await rules.post({ remotes: [remote('known')], preferredRemote: null });
  expect(remotes).not.toHaveBeenCalled();
  expect(JSON.stringify(posted)).toContain('/o/known/');
  expect(await rules.outdated()).toBe(false);
  await rules.post();
  expect(JSON.stringify(posted.at(-1))).toContain('/o/asked/');
});
