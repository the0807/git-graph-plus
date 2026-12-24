// A WSL distribution as the machine of a repository. Its host id is also what
// Orca calls the server it runs there. WSL ignores the case of the name.

const PREFIX = 'wsl:';

export const wslHost = (distro: string): string => PREFIX + distro.toLowerCase();

/** The distribution of a host id, or null when it is another kind of host. */
export const distroOf = (hostId: string): string | null => (hostId.startsWith(PREFIX) ? hostId.slice(PREFIX.length) : null);

/** Windows shows a character its file names can't hold as this much above it. */
const STAND_IN = 0xf000;
const NOT_IN_WINDOWS = /[\\:*?"<>|]/g;
const STAND_INS = /[\uF05C\uF03A\uF02A\uF03F\uF022\uF03C\uF03E\uF07C]/g;
const shift = (by: number) => (c: string) => String.fromCharCode(c.charCodeAt(0) + by);

/** What a Windows path into WSL (`\\wsl.localhost\Ubuntu\srv`) stands for. */
export function parseWslPath(path: string): { distro: string; path: string } | null {
  const match = /^\/\/(?:[?.]\/UNC\/)?(?:wsl\.localhost|wsl\$)\/([^/]+)(\/.*)?$/is.exec(path.replace(/\\/g, '/'));
  return match && { distro: match[1], path: (match[2] ?? '/').replace(STAND_INS, shift(-STAND_IN)) };
}

/** A path in a distribution with the names Windows has for its files. */
export const toWindowsNames = (path: string): string => path.replace(NOT_IN_WINDOWS, shift(STAND_IN));

/** The Windows path of one in a distribution. */
export function toWslUnc(distro: string, path: string): string {
  return `\\\\wsl.localhost\\${distro}${toWindowsNames(path).replace(/\//g, '\\')}`;
}
