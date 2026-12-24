import { logWarning } from '../../src/utils/log';
import type { OrcaCli } from './orca-cli';
import type { OrcaWorkerApi, OrcaWorkspace } from './orca-api';
import { isLocal, LOCAL, samePlace, type Place } from './place';

export interface Workspace {
  readonly id: string;
  /** Null when it is on a machine that can't be reached over SSH: a paired
   *  server, or WSL. */
  readonly place: Place | null;
}

const SSH = 'ssh:';
const RUNTIME = 'runtime:';

/** The workspaces open in Orca, also those on a server, which `workspace.list`
 *  can lack. The CLI is run only when one isn't in that list. */
export class Workspaces {
  constructor(private readonly orca: Pick<OrcaWorkerApi, 'host'>, private readonly cli: OrcaCli) {}

  /** @throws {OrcaCliError} when it isn't found and not every server could be asked. */
  async byId(id: string): Promise<Workspace | null> {
    const listed = (await this.list()).find(workspace => workspace.id === id);
    if (listed) return { id, place: await this.placeOf(listed) };
    return await this.search(() => true, workspace => workspace.id === id) ?? null;
  }

  /** @throws {OrcaCliError} as byId does. */
  async at(place: Place): Promise<Workspace | null> {
    const isThere = (workspace: Workspace) => workspace.place !== null && samePlace(workspace.place, place);
    const listed = (await this.listedOn(place.host)).find(isThere);
    if (listed || isLocal(place)) return listed ?? null;
    return await this.search(host => host === place.host, isThere) ?? null;
  }

  /** Those on one machine. @throws {OrcaCliError} when it knows of none
   *  because the server could not be asked. */
  async on(host: string): Promise<Workspace[]> {
    const listed = await this.listedOn(host);
    if (host === LOCAL) return listed;
    try {
      const servers = (await this.cli.environments()).filter(({ sshTarget }) => sshTarget !== null && SSH + sshTarget === host);
      const others = await Promise.all(servers.map(({ id }) => this.ofServer(id, host)));
      return [...listed, ...others.flat().filter(other => !listed.some(({ id }) => id === other.id))];
    } catch (err) {
      // Those Orca lists itself can still be used.
      if (listed.length === 0) throw err;
      logWarning('listing the workspaces of a server failed', err);
      return listed;
    }
  }

  private async list(): Promise<OrcaWorkspace[]> {
    return (await this.orca.host.call('workspace.list')).workspaces;
  }

  private async listedOn(host: string): Promise<Workspace[]> {
    const rows = (await this.list()).filter(({ hostId }) => (host === LOCAL
      ? hostId === null || hostId === LOCAL
      : hostId === host || hostId?.startsWith(RUNTIME)));
    const workspaces = await Promise.all(rows.map(async row => ({ id: row.id, place: await this.placeOf(row) })));
    return workspaces.filter(({ place }) => place?.host === host);
  }

  private async placeOf({ hostId, path }: OrcaWorkspace): Promise<Place | null> {
    if (hostId === null || hostId === LOCAL) return { host: LOCAL, folder: path };
    if (hostId.startsWith(SSH)) return { host: hostId, folder: path };
    if (!hostId.startsWith(RUNTIME)) return null;
    // Later versions of Orca list these (stablyai/orca#51918).
    const environment = decodeURIComponent(hostId.slice(RUNTIME.length));
    const target = (await this.cli.environments()).find(({ id }) => id === environment)?.sshTarget;
    return target ? { host: SSH + target, folder: path } : null;
  }

  /** The first that `matches` among the workspaces of the servers `asks` for;
   *  the host of one that SSH doesn't reach is null. */
  private async search(asks: (host: string | null) => boolean, matches: (workspace: Workspace) => boolean): Promise<Workspace | undefined> {
    const servers = (await this.cli.environments())
      .map(({ id, sshTarget }) => ({ id, host: sshTarget === null ? null : SSH + sshTarget }))
      .filter(({ host }) => asks(host));
    const failures: unknown[] = [];
    // One that is off must not hold up what another has.
    return new Promise((resolve, reject) => {
      const asked = servers.map(async ({ id, host }) => {
        try {
          const found = (await this.ofServer(id, host)).find(matches);
          if (found) resolve(found);
        } catch (err) {
          failures.push(err);
        }
      });
      void Promise.all(asked).then(() => {
        // It may be on the one that didn't answer.
        if (failures.length > 0) reject(failures[0]);
        else resolve(undefined);
      });
    });
  }

  private async ofServer(environment: string, host: string | null): Promise<Workspace[]> {
    return (await this.cli.worktrees(environment)).map(({ id, path }) => ({ id, place: host === null ? null : { host, folder: path } }));
  }
}
