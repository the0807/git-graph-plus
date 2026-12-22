import { readConfigValue } from './config-value';
import { literalPaths } from './pathspec';
import { spawn } from 'child_process';
import { getGitBinaryPath } from './git-binary';
import { GitError } from './git-error';
import { gitArgs } from './git-process';
import type { RepoHost } from './repo-host';
import { logWarning } from '../utils/log';

/** Difftools that need a terminal (`git difftool --tool-help` lists them as
 *  vim/neovim/emacs variants): with no TTY they wait forever, unseen. */
const TERMINAL_TOOLS = /^(n?vimdiff[123]?|emerge)$/;

/** The git access GitDifftool needs, provided by GitService. */
export interface DifftoolGitHost {
  readonly repoPath: string;
  readonly repoHost: RepoHost;
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  assertSafePath(path: string, context: string): void;
  /** A commit's first parent, or the empty tree for a root commit. */
  resolveDiffBaseRef(hash: string): Promise<string>;
  /** The environment a git process runs with. */
  processEnv(): NodeJS.ProcessEnv;
}

/** Handing a file's change to the user's configured external diff tool. */
export class GitDifftool {
  constructor(private readonly git: DifftoolGitHost) {}

  /**
   * Hand a single file's change in a commit to git's configured external diff
   * tool (#83) - the built-in editor can't render binary files. The base is the
   * same one the built-in diff uses ({@link resolveDiffBaseRef}: first parent,
   * empty tree for a root commit).
   *
   * Resolves `'none'` without launching anything when no difftool is
   * configured (none of diff.tool / merge.tool / diff.guitool / merge.guitool):
   * git would otherwise guess a tool, typically a terminal one like vimdiff,
   * which hangs invisibly with no TTY in a detached, stdio-less process. For
   * the same reason it resolves `'terminal'` when the only tool configured is
   * a known terminal one, and `'remote'` for a repository on a server: the
   * tool would open there, on no screen.
   *
   * `git difftool` opens a GUI and stays alive until the user closes it, so
   * the process is spawned detached and this method resolves `'launched'` as soon
   * as the launch succeeds - callers must not wait for the tool to exit.
   * Spawn failures reject so the caller can report them.
   */
  async openExternalDiff(hash: string, file: string): Promise<'launched' | 'none' | 'terminal' | 'remote'> {
    this.git.assertSafeRef(hash, 'openExternalDiff');
    this.git.assertSafePath(file, 'openExternalDiff');

    if (this.git.repoHost.id !== 'local') return 'remote';
    const tools = await this.getConfiguredDiffTools();
    if (!tools.tool && !tools.guiTool) return 'none';
    if (!tools.guiTool && tools.tool && TERMINAL_TOOLS.test(tools.tool)) return 'terminal';

    const base = await this.git.resolveDiffBaseRef(hash);
    this.git.assertSafeRef(base, 'openExternalDiff');

    // `--no-prompt` keeps git from stopping to ask before launching. Prefer the
    // GUI tool (`--gui`) when one is configured, since the process has no TTY.
    const args = ['difftool', '--no-prompt', ...(tools.guiTool ? ['--gui'] : []), base, hash, '--', ...literalPaths([file])];

    const proc = spawn(getGitBinaryPath(), gitArgs(args), {
      cwd: this.git.repoPath,
      env: this.git.processEnv(),
      // Detach and discard stdio: neither the extension host nor VS Code's
      // shutdown may be held open by a GUI the user leaves running, and an
      // ignored stdio pipe means no data event can keep the loop alive.
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });

    await new Promise<void>((resolve, reject) => {
      proc.once('spawn', () => resolve());
      proc.once('error', (err: Error) => reject(new GitError(err.message, null, args)));
    });

    // Nothing awaits the tool after launch, but a non-zero exit (e.g. the
    // configured tool isn't installed) is worth a log line. Only a log line:
    // the panel's warning says the graph may be incomplete, which this isn't.
    // The listener does not keep the event loop alive once the child is unref'd.
    proc.once('exit', (code: number | null) => {
      if (code) logWarning(`external difftool exited with code ${code}`);
    });
    proc.unref();
    return 'launched';
  }

  /**
   * The difftool settings `git difftool` falls back through: diff.tool then
   * merge.tool, and diff.guitool then merge.guitool for `--gui`.
   */
  private async getConfiguredDiffTools(): Promise<{ tool: string | null; guiTool: string | null }> {
    const get = (key: string) => readConfigValue(this.git, key);
    const [diffTool, mergeTool, diffGui, mergeGui] = await Promise.all([
      get('diff.tool'), get('merge.tool'), get('diff.guitool'), get('merge.guitool'),
    ]);
    return { tool: diffTool ?? mergeTool, guiTool: diffGui ?? mergeGui };
  }
}
