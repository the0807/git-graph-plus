import { appendFile, lstat, mkdir, readFile, stat, writeFile } from 'fs/promises';
import { basename, join } from 'path';
import { resolveGitDirs } from '../../src/git/git-dirs';

// Orca opens a custom editor for a file, so the graph tab needs one: a small
// file that names its repository, kept where git doesn't report it.

export const VIEW_FILE_EXTENSION = '.gitgraphplus';

/** Used where `.git` is a file (a linked worktree, a submodule): its gitdir is
 *  outside the workspace, and Orca opens only files inside. */
const WORKTREE_FOLDER = '.git-graph-plus';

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

async function excludeWorktreeFolder(workspacePath: string): Promise<void> {
  const info = join(resolveGitDirs(workspacePath).commonDir, 'info');
  const file = join(info, 'exclude');
  const line = `/${WORKTREE_FOLDER}/`;
  // Bytes: the user's patterns can be in any encoding.
  const current = await ifExists(readFile(file)) ?? Buffer.alloc(0);
  if (current.toString('latin1').split(/\r?\n/).includes(line)) return;
  await mkdir(info, { recursive: true });
  await appendFile(file, `${current.length && current.at(-1) !== 0x0a ? '\n' : ''}${line}\n`);
}

/**
 * Makes sure the workspace's view file exists and names its repository.
 * Resolves with its path relative to the workspace, `/`-separated, or null
 * when the workspace is not a git repository.
 */
export async function ensureViewFile(workspacePath: string): Promise<string | null> {
  const dotGit = await ifExists(stat(join(workspacePath, '.git')));
  if (!dotGit) return null;
  if (!dotGit.isDirectory()) await excludeWorktreeFolder(workspacePath);
  const folder = dotGit.isDirectory() ? ['.git', 'git-graph-plus'] : [WORKTREE_FOLDER];
  const name = basename(workspacePath) + VIEW_FILE_EXTENSION;
  const file = join(workspacePath, ...folder, name);
  for (const path of [join(workspacePath, ...folder), file]) {
    if ((await ifExists(lstat(path)))?.isSymbolicLink()) throw new LinkedViewFileError(path);
  }
  const content = `${JSON.stringify({ version: 1, repo: workspacePath })}\n`;
  // Left alone when it is right: writing it would reload an open tab.
  if (await ifExists(readFile(file, 'utf8')) !== content) {
    await mkdir(join(workspacePath, ...folder), { recursive: true });
    await writeFile(file, content);
  }
  return [...folder, name].join('/');
}
