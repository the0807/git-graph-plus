import { access } from 'fs/promises';
import { join } from 'path';
import { RepoDiscoveryService } from '../../src/services/repo-discovery';
import { canonicalFsPath } from '../../src/utils/fs-path';
import { samePath } from '../../src/utils/path';

/** The repository to show for an open folder: its own, the one around it, or
 *  the first one in it. */
export async function findRepo(folder: string): Promise<string | null> {
  // Without asking git: when it can't read the repository, the graph tab
  // shows why, where "not a repository" would mislead.
  if (await access(join(folder, '.git')).then(() => true, () => false)) return folder;
  const [first] = await RepoDiscoveryService.discoverRepos([folder]);
  if (first) return canonicalFsPath(first.path);
  // One may be made before the next try.
  RepoDiscoveryService.clearCache();
  return null;
}

/** Whether the tab of an open folder can lead to `repo`. */
export async function mayOpen(folder: string, repo: string): Promise<boolean> {
  if (samePath(folder, repo)) return true;
  return (await RepoDiscoveryService.discoverRepos([folder])).some(found => samePath(found.path, repo));
}
