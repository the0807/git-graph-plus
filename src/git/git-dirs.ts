import * as path from 'path';
import * as fs from 'fs';

/**
 * Resolves the real gitdir for `repoPath`. For a regular repo this is just
 * `repoPath/.git`. For a worktree-linked checkout the `.git` entry is a file
 * containing `gitdir: <abs-or-rel-path>` pointing at `<main-gitdir>/worktrees/<name>`,
 * which is where per-worktree refs (HEAD, index, MERGE_HEAD, ...) actually live.
 *
 * Returns the per-worktree gitdir plus the commondir (where shared refs live).
 * Falls back to `<repoPath>/.git` for both on any error so behavior matches
 * pre-worktree code paths.
 */
export function resolveGitDirs(repoPath: string): { gitDir: string; commonDir: string } {
  const dotGit = path.join(repoPath, '.git');
  let gitDir = dotGit;
  try {
    const stat = fs.statSync(dotGit);
    if (stat.isFile()) {
      const content = fs.readFileSync(dotGit, 'utf-8').trim();
      const m = content.match(/^gitdir:\s*(.+)$/);
      if (m) {
        const target = m[1].trim();
        gitDir = path.isAbsolute(target) ? target : path.resolve(repoPath, target);
      }
    }
  } catch {
    return { gitDir: dotGit, commonDir: dotGit };
  }
  // For a linked worktree, gitDir is <main>/worktrees/<name> and a `commondir`
  // file holds the path to the main gitdir (where refs/packed-refs/config live).
  let commonDir = gitDir;
  try {
    const commonFile = path.join(gitDir, 'commondir');
    if (fs.existsSync(commonFile)) {
      const target = fs.readFileSync(commonFile, 'utf-8').trim();
      commonDir = path.isAbsolute(target) ? target : path.resolve(gitDir, target);
    }
  } catch {
    // ignore — commonDir already defaulted to gitDir
  }
  return { gitDir, commonDir };
}
