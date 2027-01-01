import type { RepoHost } from '../../../src/git/repo-host';
import type { StorageApi } from '../orca-api';
import { Connections, type ServerConnection } from './connections';
import { ShellPool, sshArgs } from './shell-pool';
import { sshAliases } from './ssh-config';
import { connectShellHost } from './shell-repo-host';

/** The user has not said yet which server a workspace is on. */
export class ServerNotChosenError extends Error {}
/** The server has no such folder: it is likely another one. */
export class FolderNotOnServerError extends Error {}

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
    return { host: await connectShellHost(hostId, pool), dispose: () => pool.dispose() };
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
  private readonly connections = new Connections();
  /** Counts the choices. One that takes long to connect must not replace a
   *  later one, so the turn of the one that stands is kept for each server; a
   *  later one that fails changes nothing. */
  private turns = 0;
  private readonly standing = new Map<string, number>();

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
    return this.connections.get(hostId, () => this.options.connect(hostId, alias));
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
    const turn = ++this.turns;
    if (!(await this.options.aliases()).includes(alias)) throw new Error(`${alias} is not in the ssh config`);
    const connection = await this.options.connect(hostId, alias);
    try {
      if (!await connection.host.stat(folder)) throw new FolderNotOnServerError(folder);
      if ((this.standing.get(hostId) ?? 0) > turn) throw new Error(`${alias} was replaced by a later choice`);
    } catch (err) {
      connection.dispose();
      throw err;
    }
    this.standing.set(hostId, turn);
    this.connections.set(hostId, connection);
    this.chosen.set(hostId, alias);
    await this.save();
  }

  async forget(hostId: string): Promise<void> {
    this.standing.set(hostId, ++this.turns);
    this.connections.close(hostId);
    this.chosen.delete(hostId);
    await this.save();
  }

  dispose(): void {
    this.connections.dispose();
  }

  private save(): Promise<void> {
    return this.storage.set(KEY, Object.fromEntries(this.chosen));
  }
}
