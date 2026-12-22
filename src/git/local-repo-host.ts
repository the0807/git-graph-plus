import type { Stats } from 'fs';
import { access, appendFile, lstat, mkdir, readdir, readFile, readlink, realpath, stat, unlink, writeFile } from 'fs/promises';
import { homedir } from 'os';
import * as path from 'path';
import { createLimiter } from '../utils/map-limit';
import { getGitVersion } from './git-binary';
import { resolveGitDirs } from './git-dirs';
import { gitEnv, runGit } from './git-process';
import type { FileInfo, RepoHost } from './repo-host';

const fileInfo = (s: Stats): FileInfo => ({ size: s.size, mtimeMs: s.mtimeMs, isSymbolicLink: s.isSymbolicLink() });

const exists = (p: string) => access(p).then(() => true, () => false);

// A wide tree would otherwise start a read per folder all at once and risk
// EMFILE. Only the reads take a slot, never the recursion, so it can't deadlock.
const fsSlot = createLimiter(32);

const gitFolders: RepoHost['gitFolders'] = async (folder, { maxDepth, skip }) => {
  if (maxDepth <= 0) return [];
  const entries = await fsSlot(() => readdir(folder, { withFileTypes: true })).catch(() => []);
  const folders = entries.filter(e => e.isDirectory() && !skip.has(e.name) && !e.name.startsWith('.')).map(e => path.join(folder, e.name));
  return (await Promise.all(folders.map(async child => (
    // A file in a linked worktree or a submodule.
    await fsSlot(() => exists(path.join(child, '.git'))) ? [child] : gitFolders(child, { maxDepth: maxDepth - 1, skip })
  )))).flat();
};

/** Repositories on this machine. */
export const localRepoHost: RepoHost = {
  id: 'local',
  ignoresCase: process.platform === 'win32' || process.platform === 'darwin',
  get home() { return homedir(); },
  path,
  runGit: (args, { extraEnv, env, ...run }) => runGit(args, { ...run, env: gitEnv(extraEnv ?? {}, env) }),
  gitVersion: () => getGitVersion(),
  gitDirs: async repoPath => resolveGitDirs(repoPath),
  exists,
  stat: p => stat(p).then(fileInfo, () => null),
  lstat: p => lstat(p).then(fileInfo, () => null),
  realPath: p => realpath(p),
  readFile: p => readFile(p),
  readLink: p => readlink(p),
  writeFile: (p, text) => writeFile(p, text, 'utf8'),
  appendFile: (p, text) => appendFile(p, text),
  removeFile: p => unlink(p),
  makeDir: async p => { await mkdir(p, { recursive: true }); },
  gitFolders,
};
