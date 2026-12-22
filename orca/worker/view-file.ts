import { appendFile, lstat, mkdir, readFile, realpath, stat, writeFile } from 'fs/promises';
import { basename, join } from 'path';
import { resolveGitDirs } from '../../src/git/git-dirs';
import { pathBelow } from '../../src/utils/path';

// Orca opens a custom editor for a file, so the graph tab needs one: a small
// file that names its repository, kept where git doesn't report it.

export const VIEW_FILE_EXTENSION = '.gitgraphplus';

/** Used where the open folder has no gitdir in it (a linked worktree, a
 *  submodule, a folder in or around a repository): Orca opens only files
 *  inside the folder. */
const VISIBLE_FOLDER = '.git-graph-plus';

/** A repository can hold a link where the view file goes, and writing would
 *  change what it points to. */
export class LinkedViewFileError extends Error {}

/** `promise`, or null when the file does not exist. */
async function ifExists<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

async function excludeVisibleFolder(repo: string): Promise<void> {
  const info = join(resolveGitDirs(repo).commonDir, 'info');
  const file = join(info, 'exclude');
  // One line for every folder of the repository that gets opened.
  const line = `${VISIBLE_FOLDER}/`;
  // Bytes: the user's patterns can be in any encoding.
  const current = await ifExists(readFile(file)) ?? Buffer.alloc(0);
  if (current.toString('latin1').split(/\r?\n/).includes(line)) return;
  await mkdir(info, { recursive: true });
  await appendFile(file, `${current.length && current.at(-1) !== 0x0a ? '\n' : ''}${line}\n`);
}

/** Whether `folder` is `repo` or in it, also when one is spelled with a link. */
async function isIn(repo: string, folder: string): Promise<boolean> {
  const [base, path] = await Promise.all([realpath(repo), realpath(folder)]);
  return pathBelow(path, base) !== null;
}

/**
 * Makes sure the view file of an open folder exists and names the repository
 * to show. Resolves with its path relative to the folder, `/`-separated.
 */
export async function ensureViewFile(folder: string, repo: string): Promise<string> {
  const hasGitDir = (await ifExists(stat(join(folder, '.git'))))?.isDirectory() ?? false;
  if (!hasGitDir && await isIn(repo, folder)) await excludeVisibleFolder(repo);
  const place = hasGitDir ? ['.git', 'git-graph-plus'] : [VISIBLE_FOLDER];
  const name = basename(folder) + VIEW_FILE_EXTENSION;
  const file = join(folder, ...place, name);
  for (const path of [join(folder, ...place), file]) {
    if ((await ifExists(lstat(path)))?.isSymbolicLink()) throw new LinkedViewFileError(path);
  }
  const content = `${JSON.stringify({ version: 1, repo, folder })}\n`;
  // Left alone when it is right: writing it would reload an open tab.
  if (await ifExists(readFile(file, 'utf8')) !== content) {
    await mkdir(join(folder, ...place), { recursive: true });
    await writeFile(file, content);
  }
  return [...place, name].join('/');
}
