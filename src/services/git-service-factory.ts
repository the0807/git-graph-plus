import { GitService } from '../git/git-service';
import { readTimeoutMs } from '../utils/config';
import { triggerVSCodeGitAuth } from './vscode-git-bridge';

// The built-in git extension's environment (askpass, so authentication
// prompts work), once its API is available.
let builtinGitEnv: Record<string, string> | undefined;

/** Records the built-in git's environment for every GitService made after this.
 *  The ones already made are updated by their owners. */
export function setBuiltinGitEnv(env: Record<string, string>): void {
  builtinGitEnv = env;
}

/**
 * A GitService set up as the sidebar and the panel both need it: the built-in
 * git's environment, the configured timeout, and, on an auth failure
 * (missing/invalid HTTPS credentials), VS Code's own credential prompt, the
 * one the SCM panel shows. Once the user signs in, the OS credential helper
 * caches it and the retried command succeeds.
 */
export function createGitService(repoPath: string): GitService {
  const service = new GitService(repoPath);
  if (builtinGitEnv) service.setExtraEnv(builtinGitEnv);
  service.setAuthRetryHandler(remote => triggerVSCodeGitAuth(repoPath, remote));
  service.setDefaultTimeout(readTimeoutMs());
  return service;
}
