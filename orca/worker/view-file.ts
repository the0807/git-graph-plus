import { mkdir, readFile, stat, writeFile } from 'fs/promises';
import { basename, join } from 'path';
import { resolveGitDirs } from '../../src/git/git-dirs';

// Orca opens a custom editor for a file, so the graph tab needs one: a small
// file that names its repository, kept where git doesn't report it.

export const VIEW_FILE_EXTENSION = '.gitgraphplus';

/** Used where `.git` is a file (a linked worktree, a submodule): its gitdir is
 *  outside the workspace, and Orca opens only files inside. */
const WORKTREE_FOLDER = '.git-graph-plus';

const readText = (path: string) => readFile(path, 'utf8').catch(() => '');

async function excludeWorktreeFolder(workspacePath: string): Promise<void> {
  const info = join(resolveGitDirs(workspacePath).commonDir, 'info');
  const file = join(info, 'exclude');
  const line = `/${WORKTREE_FOLDER}/`;
  const current = await readText(file);
  if (current.split(/\r?\n/).includes(line)) return;
  await mkdir(info, { recursive: true });
  await writeFile(file, `${current}${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`);
}

/**
 * Makes sure the workspace's view file exists and names its repository.
 * Resolves with its path relative to the workspace, `/`-separated, or null
 * when the workspace is not a git repository.
 */
export async function ensureViewFile(workspacePath: string): Promise<string | null> {
  const dotGit = await stat(join(workspacePath, '.git')).catch(() => null);
  if (!dotGit) return null;
  if (!dotGit.isDirectory()) await excludeWorktreeFolder(workspacePath);
  const folder = dotGit.isDirectory() ? ['.git', 'git-graph-plus'] : [WORKTREE_FOLDER];
  const name = basename(workspacePath) + VIEW_FILE_EXTENSION;
  const file = join(workspacePath, ...folder, name);
  const content = `${JSON.stringify({ version: 1, repo: workspacePath })}\n`;
  // Left alone when it is right: writing it would reload an open tab.
  if (await readText(file) !== content) {
    await mkdir(join(workspacePath, ...folder), { recursive: true });
    await writeFile(file, content);
  }
  return [...folder, name].join('/');
}
