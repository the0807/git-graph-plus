// Resolved path to the git executable used for every spawned git process.
//
// Defaults to `'git'` (looked up on PATH). When git is not on PATH — common on
// Windows with portable/MSYS2 installs — the extension host resolves the
// VS Code `git.path` setting (or the built-in git extension's resolved path)
// during activation and stores it here so all spawn sites pick it up. See #18.
//
// This module is intentionally free of any `vscode` import so GitService and
// the other git callers stay unit-testable. The vscode-aware resolution lives
// in the extension entry point, which calls `setGitBinaryPath`.

import { execFile } from 'child_process';

let gitBinaryPath = 'git';

/** The git executable to spawn. */
export function getGitBinaryPath(): string {
  return gitBinaryPath;
}

/**
 * Set the git executable path. A nullish or blank value resets to the default
 * PATH lookup (`'git'`).
 */
export function setGitBinaryPath(p: string | undefined | null): void {
  gitBinaryPath = p && p.trim() ? p : 'git';
}

/**
 * Whether the configured git executable can be run (`git --version` succeeds).
 * False when git is not installed / not on PATH, or `git.path` points nowhere.
 */
export function isGitAvailable(): Promise<boolean> {
  return new Promise(resolve => {
    execFile(gitBinaryPath, ['--version'], { timeout: 10_000, windowsHide: true }, err => resolve(!err));
  });
}

export type GitVersion = [major: number, minor: number, patch: number];

/**
 * Parse `git --version` output, e.g. `git version 2.50.1 (Apple Git-155)` or
 * `git version 2.45.0.windows.1`. Null when no version number is found.
 */
export function parseGitVersion(output: string): GitVersion | null {
  const m = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(output);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
}

/** Whether `v` is at least `min`. */
export function gitVersionAtLeast(v: GitVersion, min: GitVersion): boolean {
  for (let i = 0; i < 3; i++) {
    if (v[i] !== min[i]) return v[i] > min[i];
  }
  return true;
}

// Cached per executable path, so changing `git.path` re-reads it.
let versionCache: { path: string; version: Promise<GitVersion | null> } | null = null;

/** Version of the configured git executable; null when it can't be run or read. */
export function getGitVersion(): Promise<GitVersion | null> {
  if (versionCache?.path !== gitBinaryPath) {
    const path = gitBinaryPath;
    versionCache = {
      path,
      version: new Promise(resolve => {
        execFile(path, ['--version'], { timeout: 10_000, windowsHide: true }, (err, stdout) => {
          resolve(err ? null : parseGitVersion(String(stdout)));
        });
      }),
    };
  }
  return versionCache.version;
}
