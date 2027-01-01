import { localRepoHost } from '../../src/git/local-repo-host';
import { isLocal, isPairedHost, type Place } from './place';
import type { ServerProblem } from './protocol';
import { ConnectionLostError, RemoteTimeoutError } from './ssh/remote-shell';
import { FolderNotOnServerError, ServerNotChosenError, type Servers } from './ssh/servers';
import { sshProblem } from './ssh/ssh-error';
import { text } from './strings';
import { runOnHost } from './vscode/scope';
import { wslProblem } from './wsl/wsl-error';
import type { WslHosts } from './wsl/wsl-hosts';
import { distroOf } from './wsl/wsl-path';

/** Why a server can't be used, in the user's language and with what to do.
 *  @param chosen How the user said to reach `host`. */
export function serverProblem(err: unknown, host: string, chosen: string, language: string): ServerProblem {
  const { key, detail } = sshProblem(err);
  if (err instanceof FolderNotOnServerError) return { message: text(key, language, detail), detail: '' };
  return {
    message: text(key === 'connectionFailed' ? 'serverFailed' : key, language), detail,
    // Nothing that would get around a changed key.
    ...(key === 'hostKeyUnknown' && { command: isPairedHost(host) ? chosen : `ssh ${chosen}` }),
  };
}

/** The same for a WSL distribution, in one line. */
function distroProblem(err: unknown, distro: string, language: string): string {
  const { key, detail } = wslProblem(err);
  const message = text(key, language, key === 'folderNotInDistro' ? detail : distro);
  return key === 'wslFailed' ? `${message} ${detail}`.trim() : message;
}

/** The machine of a workspace can't be used; the message is for the user. */
export class ServerUnavailableError extends Error {
  constructor(message: string, /** None when no server was chosen yet, and for WSL. */ readonly problem?: ServerProblem, options?: ErrorOptions) {
    super(message, options);
  }
}

const isOfConnection = (err: unknown) =>
  err instanceof ConnectionLostError || err instanceof RemoteTimeoutError || err instanceof FolderNotOnServerError;

/** Runs `run` on the machine of a workspace, which it connects to first. */
export type OnPlace = <T>(place: Place, run: () => Promise<T>) => Promise<T>;

/** What it gives throws {@link ServerUnavailableError} for a server that
 *  can't be connected to, or is lost meanwhile. */
export function onPlaceOf({ servers, wsl }: { servers: Servers; wsl: WslHosts }, language: () => string): OnPlace {
  return async (place, run) => {
    if (isLocal(place)) return runOnHost(localRepoHost, run);
    const distro = distroOf(place.host);
    const unavailable = (err: unknown) => {
      if (distro !== null) return new ServerUnavailableError(distroProblem(err, distro, language()), undefined, { cause: err });
      if (err instanceof ServerNotChosenError) return new ServerUnavailableError(text('serverNotChosen', language()));
      const problem = serverProblem(err, place.host, servers.chosenFor(place.host) ?? '', language());
      const line = [problem.message, problem.command, problem.detail].filter(Boolean).join(' ');
      return new ServerUnavailableError(line, problem, { cause: err });
    };
    const host = await (distro === null ? servers : wsl).host(place.host).catch((err: unknown) => { throw unavailable(err); });
    return runOnHost(host, run).catch((err: unknown) => { throw isOfConnection(err) ? unavailable(err) : err; });
  };
}
