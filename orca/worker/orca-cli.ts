import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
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
  /** The Orcas that run on other machines or in WSL. `host`: how to reach that
   *  machine without Orca (`ssh:<id>` or `wsl:<distribution>`), if it can be. */
  environments(): Promise<{ id: string; host: string | null }[]>;
  worktrees(environment: string): Promise<CliWorktree[]>;
}

/** Longer than a server in reach takes, and what a person waits. */
const TIMEOUT_MS = 8_000;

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

export function orcaCli(command: string | null): OrcaCli {
  /** The rows of `list` in what the CLI answers to `args`. */
  const run = (list: string, args: string[]) => new Promise<Record<string, unknown>[]>((resolve, reject) => {
    if (command === null) {
      reject(new OrcaCliError('Orca\'s command line tool was not found'));
      return;
    }
    execFile(command, [...args, '--json'], { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      let answer: Answer = {};
      try {
        answer = JSON.parse(stdout) as Answer;
      } catch { /* `err` or the missing list says it */ }
      const rows = answer.result?.[list];
      if (answer.ok && Array.isArray(rows)) resolve(rows as Record<string, unknown>[]);
      else reject(new OrcaCliError(answer.error?.message ?? err?.message ?? `Unexpected answer to ${args.join(' ')}`));
    });
  });
  return {
    sshHosts: async () => (await run('hosts', ['host', 'list'])).filter(host => host.kind === 'ssh')
      .map(({ id, name }) => ({ id: String(id), name: String(name) })),
    environments: async () => (await run('environments', ['environment', 'list'])).map(({ id, orcadDeployment }) => {
      const target = (orcadDeployment as { sshTargetId?: unknown } | null | undefined)?.sshTargetId;
      const distro = distroOf(String(id));
      return { id: String(id), host: typeof target === 'string' ? `ssh:${target}` : distro && wslHost(distro) };
    }),
    worktrees: async environment => (await run('worktrees', ['worktree', 'list', '--environment', environment]))
      .map(({ id, path, instanceId }) => ({ id: String(id), path: String(path), ...(typeof instanceId === 'string' && { instanceId }) })),
  };
}
