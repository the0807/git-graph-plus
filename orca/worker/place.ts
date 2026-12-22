import { samePath } from '../../src/utils/path';

export const LOCAL = 'local';

/** A folder, and the machine it is on: `local`, or `ssh:<Orca's id of the server>`. */
export interface Place { readonly host: string; readonly folder: string }

export const isLocal = ({ host }: Pick<Place, 'host'>) => host === LOCAL;

const withoutSlash = (path: string) => path.replace(/(?<=.)\/+$/, '');

/** Exact for a server: this can run outside its tab, where nothing says
 *  whether case matters there, and both sides come from Orca. */
export function samePlace(a: Place, b: Place): boolean {
  if (a.host !== b.host) return false;
  return isLocal(a) ? samePath(a.folder, b.folder) : withoutSlash(a.folder) === withoutSlash(b.folder);
}
