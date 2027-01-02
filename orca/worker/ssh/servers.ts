import type { RepoHost } from '../../../src/git/repo-host';
import type { StorageApi } from '../orca-api';
import { isPairedHost } from '../place';
import type { ServerState } from '../protocol';
import { commandLine } from './command-line';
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
  /** `chosen`: an ssh alias, or the command for a paired server. `closed`: it
   *  is no longer wanted, which has to end what was started. */
  connect?: (hostId: string, chosen: string, closed: AbortSignal) => Promise<ServerConnection>;
}

const KEY = 'sshServers';

async function connectTo(hostId: string, chosen: string, closed: AbortSignal): Promise<ServerConnection> {
  closed.throwIfAborted();
  const pool = isPairedHost(hostId) ? new ShellPool(commandLine(chosen, process.platform), [], { shell: true }) : new ShellPool('ssh', sshArgs(chosen));
  const dispose = () => {
    closed.removeEventListener('abort', dispose);
    pool.dispose();
  };
  closed.addEventListener('abort', dispose);
  try {
    return { host: await connectShellHost(hostId, pool), dispose };
  } catch (err) {
    dispose();
    throw err;
  }
}

/**
 * The servers of SSH workspaces and of those on a paired Orca server. Orca
 * tells a plugin which server a workspace is on, but not how to reach it, so
 * the user says it once: by picking an SSH server from their ssh config, and
 * for a paired one with a command that opens a shell there, as it can be a
 * container or anything else. Nothing is connected to before that.
 */
export class Servers {
  private readonly connections = new Connections();
  /** Counts the choices. One that takes long to connect must not replace a
   *  later one, so the turn of the one that stands is kept for each server; a
   *  later one that fails changes nothing. */
  private turns = 0;
  private readonly standing = new Map<string, number>();
  /** The paired servers whose command the user is changing. It is kept until
   *  another one works, as it is long to type again. */
  private readonly changing = new Set<string>();
  private readonly disposed = new AbortController();

  private constructor(
    private readonly storage: StorageApi,
    private readonly chosen: Map<string, string>,
    private readonly options: Required<ServerOptions>,
  ) {}

  static async load(storage: StorageApi, options: ServerOptions): Promise<Servers> {
    const stored = await storage.get(KEY);
    const entries = stored && typeof stored === 'object' ? Object.entries(stored) : [];
    const chosen = new Map(entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    return new Servers(storage, chosen, { aliases: sshAliases, connect: connectTo, ...options });
  }

  /** @throws {ServerNotChosenError}, or why it can't be connected to. */
  async host(hostId: string): Promise<RepoHost> {
    const chosen = this.chosen.get(hostId);
    if (chosen === undefined || this.changing.has(hostId)) throw new ServerNotChosenError();
    return this.connections.get(hostId, closed => this.options.connect(hostId, chosen, closed));
  }

  chosenFor(hostId: string): string | null {
    return this.chosen.get(hostId) ?? null;
  }

  /** The one in use, to show. */
  async inUse(hostId: string): Promise<ServerState> {
    const chosen = this.chosenFor(hostId);
    if (!isPairedHost(hostId)) return { kind: 'ssh', aliases: [], suggested: null, chosen };
    // Its command says little, but does when Orca can't be asked.
    const name = await this.options.nameOf(hostId).catch(() => null);
    return { kind: 'paired', command: chosen, ...(name !== null && { name }) };
  }

  async choices(hostId: string): Promise<ServerState> {
    if (isPairedHost(hostId)) return { kind: 'paired', command: this.chosenFor(hostId) };
    const [aliases, name] = await Promise.all([
      this.options.aliases(),
      // Only a suggestion.
      this.options.nameOf(hostId).catch(() => null),
    ]);
    return { kind: 'ssh', aliases, suggested: name !== null && aliases.includes(name) ? name : null, chosen: this.chosenFor(hostId) };
  }

  /** Connects, and keeps the choice when the workspace's folder is there. */
  async choose(hostId: string, choice: string, folder: string): Promise<void> {
    const turn = ++this.turns;
    if (!isPairedHost(hostId) && !(await this.options.aliases()).includes(choice)) throw new Error(`${choice} is not in the ssh config`);
    const connection = await this.options.connect(hostId, choice, this.disposed.signal);
    try {
      if (!await connection.host.stat(folder)) throw new FolderNotOnServerError(folder);
      if ((this.standing.get(hostId) ?? 0) > turn) throw new Error(`${choice} was replaced by a later choice`);
    } catch (err) {
      connection.dispose();
      throw err;
    }
    this.standing.set(hostId, turn);
    this.connections.set(hostId, connection);
    this.chosen.set(hostId, choice);
    this.changing.delete(hostId);
    await this.save();
  }

  async forget(hostId: string): Promise<void> {
    this.standing.set(hostId, ++this.turns);
    this.connections.close(hostId);
    if (isPairedHost(hostId)) {
      this.changing.add(hostId);
      return;
    }
    this.chosen.delete(hostId);
    await this.save();
  }

  dispose(): void {
    this.disposed.abort();
    this.connections.dispose();
  }

  private save(): Promise<void> {
    return this.storage.set(KEY, Object.fromEntries(this.chosen));
  }
}
