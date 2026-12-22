import { currentRepoHost } from '../../src/git/current-host';
import { pathBelow } from '../../src/utils/path';
import { LOCAL } from './place';
import type { View } from './protocol';

// Orca opens a custom editor for a file, so the graph tab needs one: a small
// file that names its repository, kept where git doesn't report it. For a
// workspace on a server it is there too.

export const VIEW_FILE_EXTENSION = '.gitgraphplus';

/** Used where the open folder has no gitdir in it (a linked worktree, a
 *  submodule, a folder in or around a repository): Orca opens only files
 *  inside the folder. */
const VISIBLE_FOLDER = '.git-graph-plus';

/** A repository can hold a link where the view file goes, and writing would
 *  change what it points to. */
export class LinkedViewFileError extends Error {}

async function excludeVisibleFolder(repo: string): Promise<void> {
  const host = currentRepoHost();
  const info = host.path.join((await host.gitDirs(repo)).commonDir, 'info');
  const file = host.path.join(info, 'exclude');
  // One line for every folder of the repository that gets opened.
  const line = `${VISIBLE_FOLDER}/`;
  // Bytes: the user's patterns can be in any encoding.
  const current = await host.exists(file) ? await host.readFile(file) : Buffer.alloc(0);
  if (current.toString('latin1').split(/\r?\n/).includes(line)) return;
  await host.makeDir(info);
  await host.appendFile(file, `${current.length && current.at(-1) !== 0x0a ? '\n' : ''}${line}\n`);
}

/** Whether `folder` is `repo` or in it, also when one is spelled with a link. */
async function isIn(repo: string, folder: string): Promise<boolean> {
  const host = currentRepoHost();
  const [base, path] = await Promise.all([host.realPath(repo), host.realPath(folder)]);
  return pathBelow(path, base) !== null;
}

/**
 * Makes sure the view file of an open folder exists and names the repository
 * to show. Resolves with its path relative to the folder, `/`-separated.
 */
export async function ensureViewFile(folder: string, repo: string): Promise<string> {
  const host = currentRepoHost();
  const { join, basename } = host.path;
  // A gitdir is a folder, and `HEAD` is in every one; a linked worktree's or
  // submodule's `.git` is a file.
  const hasGitDir = await host.exists(join(folder, '.git', 'HEAD'));
  if (!hasGitDir && await isIn(repo, folder)) await excludeVisibleFolder(repo);
  const place = hasGitDir ? ['.git', 'git-graph-plus'] : [VISIBLE_FOLDER];
  const name = basename(folder) + VIEW_FILE_EXTENSION;
  const parent = join(folder, ...place);
  const file = join(parent, name);
  const [parentInfo, info] = await Promise.all([host.lstat(parent), host.lstat(file)]);
  for (const [path, found] of [[parent, parentInfo], [file, info]] as const) if (found?.isSymbolicLink) throw new LinkedViewFileError(path);
  const view: View = { repo, folder, ...(host.id !== LOCAL && { host: host.id }) };
  const content = `${JSON.stringify({ version: 1, ...view })}\n`;
  // Left alone when it is right: writing it would reload an open tab.
  if (!info || (await host.readFile(file)).toString() !== content) {
    await host.makeDir(parent);
    await host.writeFile(file, content);
  }
  return [...place, name].join('/');
}
