import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import { pairedHost } from './place';
import { distroOf, wslHost } from './wsl/wsl-path';

// What Orca's plugin API leaves out: its `workspace.list` lacks the workspaces
// of a server Orca runs on (stablyai/orca#51917) and, before host API 1.11,
// those in WSL, and nothing names an SSH server.

/** Orca's CLI is not there, or failed. */
export class OrcaCliError extends Error {}

export interface CliWorktree {
  id: string;
  path: string;
  /** What Orca's plugin API can name it by instead of `id`. */
  instanceId?: string;
}

export interface OrcaCli {
  /** The SSH servers set up in Orca. */
  sshHosts(): Promise<{ id: string; name: string }[]>;
  /** The Orcas that run on other machines or in WSL. `host`: as in `Place`. */
  environments(): Promise<{ id: string; name: string; host: string }[]>;
  worktrees(environment: string): Promise<CliWorktree[]>;
  /** Shows a worktree of another Orca in this computer's window. False when it
   *  wasn't shown here: before 1.4.329 only that Orca's own window was asked. */
  showWorktree(environment: string, id: string): Promise<boolean>;
}

/** Longer than a server in reach takes, and what a person waits. */
const TIMEOUT_MS = 8_000;
/** Orca gives the server and its own window 12 seconds each, then asks the
 *  server's window. */
const SHOW_TIMEOUT_MS = 40_000;

/** On Linux another program is often called `orca`: the screen reader. */
const NAMES: Partial<Record<NodeJS.Platform, string[]>> = { win32: ['orca.exe'], linux: ['orca-ide', 'orca'] };

/** The CLI that came with the running Orca, which names it since 1.4.324.
 *  Before, it isn't on the PATH either, and Orca names its folder in the
 *  environment only when it runs the worker in Bun. In Electron,
 *  `electronResources` (`process.resourcesPath`) is that folder. */
export function findOrcaCli(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, electronResources?: string): string | null {
  if (env.ORCA_CLI_COMMAND && existsSync(env.ORCA_CLI_COMMAND)) return env.ORCA_CLI_COMMAND;
  const resources = env.ORCA_APP_RESOURCES_PATH || electronResources;
  if (!resources) return null;
  return (NAMES[platform] ?? ['orca']).map(name => join(resources, 'bin', name)).find(path => existsSync(path)) ?? null;
}

interface Answer { ok?: boolean; error?: { message?: string }; result?: Record<string, unknown> }

const unexpected = (args: string[]) => `Unexpected answer to ${args.join(' ')}`;

export function orcaCli(command: string | null): OrcaCli {
  const ask = (args: string[], timeout = TIMEOUT_MS) => new Promise<Record<string, unknown>>((resolve, reject) => {
    if (command === null) {
      reject(new OrcaCliError('Orca\'s command line tool was not found'));
      return;
    }
    execFile(command, [...args, '--json'], { timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      let answer: Answer = {};
      try {
        answer = JSON.parse(stdout) as Answer;
      } catch { /* `err` or the missing result says it */ }
      if (answer.ok && answer.result) resolve(answer.result);
      else reject(new OrcaCliError(answer.error?.message ?? err?.message ?? unexpected(args)));
    });
  });
  /** The rows of `list` in what the CLI answers to `args`. */
  const run = async (list: string, args: string[]) => {
    const rows = (await ask(args))[list];
    if (!Array.isArray(rows)) throw new OrcaCliError(unexpected(args));
    return rows as Record<string, unknown>[];
  };
  return {
    sshHosts: async () => (await run('hosts', ['host', 'list'])).filter(host => host.kind === 'ssh')
      .map(({ id, name }) => ({ id: String(id), name: String(name) })),
    environments: async () => (await run('environments', ['environment', 'list'])).map(({ id, name, orcadDeployment }) => {
      const target = (orcadDeployment as { sshTargetId?: unknown } | null | undefined)?.sshTargetId;
      const distro = distroOf(String(id));
      const host = typeof target === 'string' ? `ssh:${target}` : distro === null ? pairedHost(String(id)) : wslHost(distro);
      return { id: String(id), name: String(name), host };
    }),
    worktrees: async environment => (await run('worktrees', ['worktree', 'list', '--environment', environment]))
      .map(({ id, path, instanceId }) => ({ id: String(id), path: String(path), ...(typeof instanceId === 'string' && { instanceId }) })),
    // It names the server's window only when it asked that one.
    showWorktree: async (environment, id) =>
      (await ask(['worktree', 'activate', '--environment', environment, '--worktree', `id:${id}`], SHOW_TIMEOUT_MS)).hostWindow === undefined,
  };
}
