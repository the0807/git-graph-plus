import { afterEach, expect, it, vi } from 'vitest';
import { setRepoHostSource } from '../../git/current-host';
import { localRepoHost } from '../../git/local-repo-host';

const { FileWatcher, RepoPoller } = vi.hoisted(() => ({ FileWatcher: class {}, RepoPoller: class {} }));
vi.mock('../file-watcher', () => ({ FileWatcher }));
vi.mock('../repo-poller', () => ({ RepoPoller }));
import { createRepoWatcher } from '../repo-watcher';

afterEach(() => setRepoHostSource(() => localRepoHost));

const options = { visibility: { visible: true, onChange: () => ({ dispose: () => {} }) } };

it('watches the files of a repository here, and looks at one on a server now and then', () => {
  expect(createRepoWatcher('/r', () => {}, options)).toBeInstanceOf(FileWatcher);
  setRepoHostSource(() => ({ ...localRepoHost, id: 'ssh:1' }));
  expect(createRepoWatcher('/r', () => {}, options)).toBeInstanceOf(RepoPoller);
});
