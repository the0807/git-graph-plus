import type { RepoHost } from '../../../src/git/repo-host';

export interface ServerConnection { host: RepoHost; dispose(): void }

/** One connection for each machine, kept until it is closed. */
export class Connections {
  private readonly open = new Map<string, Promise<ServerConnection>>();

  /** The one to `hostId`, made with `connect` when there is none. One that
   *  fails isn't kept. */
  async get(hostId: string, connect: () => Promise<ServerConnection>): Promise<RepoHost> {
    return (await (this.open.get(hostId) ?? this.keep(hostId, connect()))).host;
  }

  /** Takes the place of the one there was. */
  set(hostId: string, connection: ServerConnection): void {
    this.close(hostId);
    void this.keep(hostId, Promise.resolve(connection));
  }

  close(hostId: string): void {
    // One that fails has closed itself.
    this.open.get(hostId)?.then(connection => connection.dispose(), () => {});
    this.open.delete(hostId);
  }

  dispose(): void {
    for (const hostId of [...this.open.keys()]) this.close(hostId);
  }

  private keep(hostId: string, connection: Promise<ServerConnection>): Promise<ServerConnection> {
    this.open.set(hostId, connection);
    connection.catch(() => { if (this.open.get(hostId) === connection) this.open.delete(hostId); });
    return connection;
  }
}
