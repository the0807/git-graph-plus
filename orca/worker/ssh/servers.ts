import type { RepoHost } from '../../../src/git/repo-host';
import type { StorageApi } from '../orca-api';
import { ShellPool, sshArgs } from './shell-pool';
import { sshAliases } from './ssh-config';
import { connectSshHost } from './ssh-repo-host';

/** The user has not said yet which server a workspace is on. */
export class ServerNotChosenError extends Error {}
/** The server has no such folder: it is likely another one. */
export class FolderNotOnServerError extends Error {}

export interface ServerConnection { host: RepoHost; dispose(): void }

export interface ServerOptions {
  aliases?: () => Promise<string[]>;
  /** What Orca calls the server. */
  nameOf: (hostId: string) => Promise<string | null>;
  connect?: (hostId: string, alias: string) => Promise<ServerConnection>;
}

const KEY = 'sshServers';

async function connectOverSsh(hostId: string, alias: string): Promise<ServerConnection> {
  const pool = new ShellPool('ssh', sshArgs(alias));
  try {
    return { host: await connectSshHost(hostId, pool), dispose: () => pool.dispose() };
  } catch (err) {
    pool.dispose();
    throw err;
  }
}

/**
 * The servers of SSH workspaces. Orca tells a plugin which server a workspace
 * is on, but not how to reach it, so the user picks it once from their ssh
 * config. Nothing is connected to before that.
 */
export class Servers {
  private readonly connections = new Map<string, Promise<ServerConnection>>();

  private constructor(
    private readonly storage: StorageApi,
    private readonly chosen: Map<string, string>,
    private readonly options: Required<ServerOptions>,
  ) {}

  static async load(storage: StorageApi, options: ServerOptions): Promise<Servers> {
    const stored = await storage.get(KEY);
    const entries = stored && typeof stored === 'object' ? Object.entries(stored) : [];
    const chosen = new Map(entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    return new Servers(storage, chosen, { aliases: sshAliases, connect: connectOverSsh, ...options });
  }

  /** @throws {ServerNotChosenError}, or why it can't be connected to. */
  async host(hostId: string): Promise<RepoHost> {
    const alias = this.chosen.get(hostId);
    if (alias === undefined) throw new ServerNotChosenError();
    const connection = this.connections.get(hostId) ?? this.keep(hostId, this.options.connect(hostId, alias));
    return (await connection).host;
  }

  chosenFor(hostId: string): string | null {
    return this.chosen.get(hostId) ?? null;
  }

  async choices(hostId: string): Promise<{ aliases: string[]; suggested: string | null; chosen: string | null }> {
    const [aliases, name] = await Promise.all([
      this.options.aliases(),
      // Only a suggestion.
      this.options.nameOf(hostId).catch(() => null),
    ]);
    return { aliases, suggested: name !== null && aliases.includes(name) ? name : null, chosen: this.chosenFor(hostId) };
  }

  /** Connects, and keeps the choice when the workspace's folder is there. */
  async choose(hostId: string, alias: string, folder: string): Promise<void> {
    if (!(await this.options.aliases()).includes(alias)) throw new Error(`${alias} is not in the ssh config`);
    const connection = await this.options.connect(hostId, alias);
    if (!await connection.host.stat(folder)) {
      connection.dispose();
      throw new FolderNotOnServerError(folder);
    }
    this.close(hostId);
    void this.keep(hostId, Promise.resolve(connection));
    this.chosen.set(hostId, alias);
    await this.save();
  }

  async forget(hostId: string): Promise<void> {
    this.close(hostId);
    this.chosen.delete(hostId);
    await this.save();
  }

  dispose(): void {
    for (const hostId of [...this.connections.keys()]) this.close(hostId);
  }

  private keep(hostId: string, connection: Promise<ServerConnection>): Promise<ServerConnection> {
    this.connections.set(hostId, connection);
    connection.catch(() => { if (this.connections.get(hostId) === connection) this.connections.delete(hostId); });
    return connection;
  }

  private close(hostId: string): void {
    // One that fails has closed itself.
    this.connections.get(hostId)?.then(connection => connection.dispose(), () => {});
    this.connections.delete(hostId);
  }

  private save(): Promise<void> {
    return this.storage.set(KEY, Object.fromEntries(this.chosen));
  }
}
