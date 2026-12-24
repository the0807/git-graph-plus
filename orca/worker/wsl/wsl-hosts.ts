import { win32 } from 'path';
import type { RepoHost } from '../../../src/git/repo-host';
import { Connections, type ServerConnection } from '../ssh/connections';
import { ShellPool } from '../ssh/shell-pool';
import { connectShellHost } from '../ssh/shell-repo-host';
import { saidByWsl } from './wsl-error';
import { distroOf } from './wsl-path';

export interface WslCommand { command: string; args: string[]; env: NodeJS.ProcessEnv }

/** A shell in a distribution. By its full path: Windows would look for a
 *  program in the current folder first. */
export function wslCommand(distro: string, env: NodeJS.ProcessEnv): WslCommand {
  return {
    command: win32.join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe'),
    args: ['-d', distro, '--exec', 'sh'],
    // Its own messages are UTF-16 otherwise.
    env: { ...env, WSL_UTF8: '1' },
  };
}

export async function connectDistro(hostId: string, { command, args, env }: WslCommand): Promise<ServerConnection> {
  const pool = new ShellPool(command, args, { env });
  try {
    const host = await connectShellHost(hostId, pool, { lost: 'wslConnectionLost', notConnected: 'wslNotConnected', reason: saidByWsl });
    return { host, dispose: () => pool.dispose() };
  } catch (err) {
    pool.dispose();
    throw err;
  }
}

/** The distributions of WSL workspaces. The host id names one, so there is
 *  nothing to ask the user, as there is for a server (`Servers`). */
export class WslHosts {
  private readonly connections = new Connections();

  constructor(private readonly connect = (hostId: string) => connectDistro(hostId, wslCommand(distroOf(hostId) ?? '', process.env))) {}

  /** @throws why it can't be connected to: see `wslProblem`. */
  host(hostId: string): Promise<RepoHost> {
    return this.connections.get(hostId, () => this.connect(hostId));
  }

  dispose(): void {
    this.connections.dispose();
  }
}
