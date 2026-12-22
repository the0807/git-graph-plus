import { localRepoHost } from '../../src/git/local-repo-host';
import { isLocal, type Place } from './place';
import type { ServerProblem } from './protocol';
import { ConnectionLostError, RemoteTimeoutError } from './ssh/remote-shell';
import { FolderNotOnServerError, ServerNotChosenError, type Servers } from './ssh/servers';
import { sshProblem } from './ssh/ssh-error';
import { text } from './strings';
import { runOnHost } from './vscode/scope';

/** Why a server can't be used, in the user's language and with what to do. */
export function serverProblem(err: unknown, alias: string, language: string): ServerProblem {
  const { key, detail } = sshProblem(err);
  if (err instanceof FolderNotOnServerError) return { message: text(key, language, detail), detail: '' };
  return {
    message: text(key === 'connectionFailed' ? 'serverFailed' : key, language), detail,
    // Nothing that would get around a changed key.
    ...(key === 'hostKeyUnknown' && { command: `ssh ${alias}` }),
  };
}

/** The server of a workspace can't be used; the message is for the user. */
export class ServerUnavailableError extends Error {
  constructor(message: string, /** None when no server was chosen yet. */ readonly problem?: ServerProblem, options?: ErrorOptions) {
    super(message, options);
  }
}

const isOfConnection = (err: unknown) =>
  err instanceof ConnectionLostError || err instanceof RemoteTimeoutError || err instanceof FolderNotOnServerError;

/** Runs `run` on the machine of a workspace, which it connects to first. */
export type OnPlace = <T>(place: Place, run: () => Promise<T>) => Promise<T>;

/** What it gives throws {@link ServerUnavailableError} for a server that
 *  can't be connected to, or is lost meanwhile. */
export function onPlaceOf(servers: Servers, language: () => string): OnPlace {
  return async (place, run) => {
    if (isLocal(place)) return runOnHost(localRepoHost, run);
    const unavailable = (err: unknown) => {
      if (err instanceof ServerNotChosenError) return new ServerUnavailableError(text('serverNotChosen', language()));
      const problem = serverProblem(err, servers.chosenFor(place.host) ?? '', language());
      const line = [problem.message, problem.command, problem.detail].filter(Boolean).join(' ');
      return new ServerUnavailableError(line, problem, { cause: err });
    };
    const host = await servers.host(place.host).catch((err: unknown) => { throw unavailable(err); });
    return runOnHost(host, run).catch((err: unknown) => { throw isOfConnection(err) ? unavailable(err) : err; });
  };
}
