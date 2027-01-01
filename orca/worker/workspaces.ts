import { logWarning } from '../../src/utils/log';
import type { CliWorktree, OrcaCli } from './orca-cli';
import type { OrcaWorkerApi, OrcaWorkspace, WorkspaceList } from './orca-api';
import { isLocal, isOnServer, LOCAL, placeOnThisComputer, samePlace, type Place } from './place';
import { distroOf, toWindowsNames, wslHost } from './wsl/wsl-path';

export interface Workspace {
  readonly id: string;
  /** Null when it is on a machine that only Orca can reach: a paired server. */
  readonly place: Place | null;
  /** Orca has a folder in WSL by its Windows path. */
  readonly byWindowsPath?: true;
  /** The Orca that runs on its server, when only that one lists it. */
  readonly environment?: string;
}

/** What Orca's `editor.open` takes for a file of a workspace, by its
 *  `/`-separated path in it. */
export const inEditor = ({ id, byWindowsPath }: Pick<Workspace, 'id' | 'byWindowsPath'>, path: string) =>
  ({ workspaceId: id, path: byWindowsPath ? toWindowsNames(path) : path });

const SSH = 'ssh:';
const RUNTIME = 'runtime:';
const environmentOf = (hostId: string) => decodeURIComponent(hostId.slice(RUNTIME.length));

/** The first host API whose `workspace.list` has the workspaces in WSL. */
const LISTS_WSL = 11;

/** What the plugin API calls a worktree in WSL since then; the CLI has the
 *  older id. Null when the CLI doesn't give what it is made of. */
const pluginId = (environment: string, { instanceId }: CliWorktree) => (instanceId === undefined ? null
  : `identity:wt2:${encodeURIComponent(RUNTIME + encodeURIComponent(environment))}:${encodeURIComponent(instanceId)}`);

/** Whether Orca listed all it has in the distribution `host` is. */
function listsAllOn(host: string, { workspaces, truncated, skippedHosts = [] }: WorkspaceList): boolean {
  const isThere = ({ hostId }: { hostId: string | null }) => {
    const distro = hostId?.startsWith(RUNTIME) ? distroOf(environmentOf(hostId)) : null;
    return distro !== null && wslHost(distro) === host;
  };
  return !truncated && workspaces.some(isThere) && !skippedHosts.some(isThere);
}

/** The workspaces open in Orca, also those on a server, which `workspace.list`
 *  can lack. The CLI is run only when one isn't in that list. */
export class Workspaces {
  constructor(
    private readonly orca: Pick<OrcaWorkerApi, 'api' | 'host'>,
    private readonly cli: OrcaCli,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  /** @throws {OrcaCliError} when it isn't found and not every server could be asked. */
  async byId(id: string): Promise<Workspace | null> {
    const listed = (await this.list()).workspaces.find(workspace => workspace.id === id);
    if (listed) return this.workspaceOf(listed);
    return await this.search(() => true, workspace => workspace.id === id, id) ?? null;
  }

  /** Where to open what is at `place`. Orca can have a folder in WSL twice, by
   *  its Windows path and by the distribution's: then the one in view.
   *  @throws {OrcaCliError} as byId does. */
  async toOpen(place: Place): Promise<Workspace | null> {
    const id = await this.inView();
    // Without the one in view, any will do.
    const viewed = id === null ? null : await this.byId(id).catch(() => null);
    return viewed?.place && samePlace(viewed.place, place) ? viewed : this.at(place);
  }

  /** Shows it in Orca's window; false when that could not be done here. */
  async show({ id, environment }: Workspace): Promise<boolean> {
    // `workspace.open` takes none of a server that Orca runs on (stablyai/orca#51917).
    if (environment !== undefined) return this.cli.showWorktree(environment, id);
    await this.orca.host.call('workspace.open', { workspaceId: id });
    return true;
  }

  async inView(): Promise<string | null> {
    return (await this.orca.host.call('workspace.readContext'))?.workspaceId ?? null;
  }

  /** @throws {OrcaCliError} as byId does. */
  async at(place: Place): Promise<Workspace | null> {
    const isThere = (workspace: Workspace) => workspace.place !== null && samePlace(workspace.place, place);
    const listed = (await this.listedOn(place.host, await this.list())).find(isThere);
    if (listed || isLocal(place)) return listed ?? null;
    return await this.search(host => host === place.host, isThere) ?? null;
  }

  /** Where the folder that a view file names is, or null when it isn't open.
   *  Another computer, which has its own id for the server, can have written
   *  the file: then it is the workspace in view, as the file is in that one.
   *  @throws {OrcaCliError} as byId does. */
  async placeOfView(named: Place): Promise<Place | null> {
    if (await this.at(named)) return named;
    const id = isOnServer(named) ? await this.inView() : null;
    const place = id === null ? null : (await this.byId(id))?.place;
    return place && isOnServer(place) && samePlace(place, { ...named, host: place.host }) ? place : null;
  }

  /** Those on one machine. @throws {OrcaCliError} when it knows of none
   *  because the server could not be asked. */
  async on(host: string): Promise<Workspace[]> {
    const list = await this.list();
    const listed = await this.listedOn(host, list);
    if (host === LOCAL || (this.orca.api.minor >= LISTS_WSL && listsAllOn(host, list))) return listed;
    try {
      const servers = (await this.cli.environments()).filter(server => server.host === host);
      const others = await Promise.all(servers.map(({ id }) => this.ofServer(id, host)));
      return [...listed, ...others.flat().filter(other => !listed.some(({ id }) => id === other.id))];
    } catch (err) {
      // Those Orca lists itself can still be used.
      if (listed.length === 0) throw err;
      logWarning('listing the workspaces of a server failed', err);
      return listed;
    }
  }

  private list(): Promise<WorkspaceList> {
    return this.orca.host.call('workspace.list');
  }

  private async listedOn(host: string, { workspaces: all }: WorkspaceList): Promise<Workspace[]> {
    const rows = all.filter(row => {
      const known = this.knownPlace(row);
      return known === undefined ? host.startsWith(SSH) : known?.host === host;
    });
    const workspaces = await Promise.all(rows.map(row => this.workspaceOf(row)));
    return workspaces.filter(({ place }) => place?.host === host);
  }

  private async workspaceOf(row: OrcaWorkspace): Promise<Workspace> {
    const place = await this.placeOf(row);
    const isHere = row.hostId === null || row.hostId === LOCAL;
    return { id: row.id, place, ...(isHere && place && !isLocal(place) && { byWindowsPath: true }) };
  }

  /** Undefined when only the CLI can tell. */
  private knownPlace({ hostId, path }: OrcaWorkspace): Place | null | undefined {
    if (hostId === null || hostId === LOCAL) return placeOnThisComputer(path, this.platform);
    if (hostId.startsWith(SSH)) return { host: hostId, folder: path };
    if (!hostId.startsWith(RUNTIME)) return null;
    const distro = distroOf(environmentOf(hostId));
    return distro === null ? undefined : { host: wslHost(distro), folder: path };
  }

  private async placeOf(row: OrcaWorkspace): Promise<Place | null> {
    const known = this.knownPlace(row);
    if (known !== undefined) return known;
    // Later versions of Orca list these (stablyai/orca#51918).
    const environment = environmentOf(row.hostId!);
    const host = (await this.cli.environments()).find(({ id }) => id === environment)?.host;
    return host ? { host, folder: row.path } : null;
  }

  /** The first that `matches` among the workspaces of the servers `asks` for;
   *  the host of one that can't be reached without Orca is null. `wanted`: the
   *  id it is asked by, which the CLI can have in its older form. */
  private async search(asks: (host: string | null) => boolean, matches: (workspace: Workspace) => boolean, wanted?: string): Promise<Workspace | undefined> {
    const servers = (await this.cli.environments()).filter(({ host }) => asks(host));
    const failures: unknown[] = [];
    // One that is off must not hold up what another has.
    return new Promise((resolve, reject) => {
      const asked = servers.map(async ({ id, host }) => {
        try {
          const found = (await this.ofServer(id, host, wanted)).find(matches);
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

  private async ofServer(environment: string, host: string | null, wanted?: string): Promise<Workspace[]> {
    return (await this.cli.worktrees(environment)).map(worktree => ({
      id: wanted !== undefined && pluginId(environment, worktree) === wanted ? wanted : worktree.id,
      place: host === null ? null : { host, folder: worktree.path },
      ...(host !== null && isOnServer({ host }) && { environment }),
    }));
  }
}
