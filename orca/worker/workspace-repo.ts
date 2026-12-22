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
  // Nothing tells the cache about repositories made, renamed or deleted since.
  RepoDiscoveryService.clearCache();
  const [first] = await RepoDiscoveryService.discoverRepos([folder]);
  return first ? canonicalFsPath(first.path) : null;
}

/** Whether the tab of an open folder can lead to `repo`. */
export async function mayOpen(folder: string, repo: string): Promise<boolean> {
  if (samePath(folder, repo)) return true;
  const isFound = async () => (await RepoDiscoveryService.discoverRepos([folder])).some(found => samePath(found.path, repo));
  if (await isFound()) return true;
  // It may have been made since the last scan.
  RepoDiscoveryService.clearCache();
  return isFound();
}
