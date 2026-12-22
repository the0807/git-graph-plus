import type { Stats } from 'fs';
import { access, lstat, readFile, readlink, stat, unlink, writeFile } from 'fs/promises';
import * as path from 'path';
import { getGitVersion } from './git-binary';
import { resolveGitDirs } from './git-dirs';
import { gitEnv, runGit } from './git-process';
import type { FileInfo, RepoHost } from './repo-host';

const fileInfo = (s: Stats): FileInfo => ({ size: s.size, mtimeMs: s.mtimeMs, isSymbolicLink: s.isSymbolicLink() });

/** Repositories on this machine. */
export const localRepoHost: RepoHost = {
  path,
  runGit: (args, { extraEnv, env, ...run }) => runGit(args, { ...run, env: gitEnv(extraEnv ?? {}, env) }),
  gitVersion: () => getGitVersion(),
  gitDirs: async repoPath => resolveGitDirs(repoPath),
  exists: p => access(p).then(() => true, () => false),
  stat: p => stat(p).then(fileInfo, () => null),
  lstat: p => lstat(p).then(fileInfo, () => null),
  readFile: p => readFile(p),
  readLink: p => readlink(p),
  writeFile: (p, text) => writeFile(p, text, 'utf8'),
  removeFile: p => unlink(p),
};
