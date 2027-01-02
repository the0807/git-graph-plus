import { samePath } from '../../src/utils/path';
import { parseWslPath, wslHost } from './wsl/wsl-path';

export const LOCAL = 'local';

/** A folder, and the machine it is on: `local`, `ssh:<Orca's id of the
 *  server>`, `wsl:<distribution>` or, for a paired Orca server that Orca did
 *  not set up over SSH, `runtime:<Orca's id of it>`. */
export interface Place { readonly host: string; readonly folder: string }

const SSH = 'ssh:';
/** Also what Orca's `hostId` of such a workspace starts with. */
export const RUNTIME = 'runtime:';

export const pairedHost = (environment: string) => RUNTIME + encodeURIComponent(environment);
export const isPairedHost = (host: string) => host.startsWith(RUNTIME);
export const isOnServer = ({ host }: Pick<Place, 'host'>) => host.startsWith(SSH) || isPairedHost(host);
export const isLocal = ({ host }: Pick<Place, 'host'>) => host === LOCAL;

/** Where a path that Orca has for this computer is: Windows' paths into WSL are
 *  in the distribution. */
export function placeOnThisComputer(folder: string, platform: NodeJS.Platform): Place {
  const inWsl = platform === 'win32' ? parseWslPath(folder) : null;
  return inWsl ? { host: wslHost(inWsl.distro), folder: inWsl.path } : { host: LOCAL, folder };
}

const withoutSlash = (path: string) => path.replace(/(?<=.)\/+$/, '');

/** Exact for a server: this can run outside its tab, where nothing says
 *  whether case matters there, and both sides come from Orca. */
export function samePlace(a: Place, b: Place): boolean {
  if (a.host !== b.host) return false;
  return isLocal(a) ? samePath(a.folder, b.folder) : withoutSlash(a.folder) === withoutSlash(b.folder);
}
