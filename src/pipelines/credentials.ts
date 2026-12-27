import type { GitRemotes } from '../git/git-remotes';
import type { HostActions } from '../host/host-actions';
import { logWarning } from '../utils/log';
import { FORGE_CLI, glabSend, type runCli } from './cli';
import { githubRunsPath } from './github';
import { gitlabRunsPath } from './gitlab';
import { GRAPHQL_PATH } from './graphql';
import { ForgeError, type AuthHeader, type createConditionalRequest } from './http';
import { MAX_LOG_BYTES } from './job-log';
import type { CliName, Project, Send } from './types';

export interface Connection {
  /** Without a login: only what a public repository shows anyone. */
  missing: Disconnected | null;
  send: Send;
}

/** No login lets us in: what the user can do about it. */
export interface Disconnected {
  cli: CliName;
  /** The program is here, only not signed in. */
  installed: boolean;
  /** The editor can sign in to it. */
  canSignIn: boolean;
}

export interface ConnectDeps {
  githubSession: HostActions['githubSession'];
  runCli: (...args: Parameters<typeof runCli>) => ReturnType<typeof runCli>;
  savedLogin: GitRemotes['savedLogin'];
  createRequest: typeof createConditionalRequest;
}

/** The editor's account is on this computer: later than this it won't come. */
const SESSION_TIMEOUT_MS = 5_000;
/** As the editor starts, it answers only once its own extensions run: by then the
 *  forge's program can have. */
const SESSION_WAIT_MS = 300;
const MAX_JSON_BYTES = 32 * 1024 * 1024;

/** A job's log, of which only the end is needed. */
const isLog = (path: string) => /\/jobs\/\d+\/(?:logs|trace)$/.test(path);

function httpSend(project: Project, auth: AuthHeader, request: ReturnType<typeof createConditionalRequest>): Send {
  return ({ method, path, body }) => {
    const keepEnd = isLog(path);
    return request(path === GRAPHQL_PATH ? project.graphqlUrl : `${project.apiBase}${path}`, { method, auth, body, keepEnd, maxBytes: keepEnd ? MAX_LOG_BYTES : MAX_JSON_BYTES });
  };
}

/** `send` for which the answers to a GET of some paths are already here or on
 *  their way. Given only to the very first requests, of which the one for `last`
 *  ends that: later there may be newer ones. */
function startingWith(answers: Map<string, Promise<string>>, last: string, send: Send): Send {
  return async request => {
    const known = request.method === 'GET' ? answers.get(request.path) : undefined;
    if (known && request.path !== last) answers.delete(request.path);
    else answers.clear();
    return known ?? send(request);
  };
}

/** The login of the editor's account, null when it has none or doesn't say. */
async function editorLogin(session: Promise<string | null> | undefined): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(resolve => {
    timer = setTimeout(() => {
      logWarning('the editor did not answer about its GitHub account');
      resolve(null);
    }, SESSION_TIMEOUT_MS);
  });
  try {
    return await Promise.race([session ?? null, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Whether `work` takes longer than `ms`. */
async function isLate(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<true>(resolve => { timer = setTimeout(() => resolve(true), ms); });
  try {
    // Its failure is for whoever uses its result.
    return await Promise.race([work.then(() => false, () => false), late]);
  } finally {
    clearTimeout(timer);
  }
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * Find a login that sees the project, among those the user already has: the
 * editor's account, the forge's program, then what git keeps for the host.
 * The first one that gets the list of runs is used, and has it for whoever
 * asks for it first. Rejects with a ForgeError when the
 * forge can't be asked, or knows the user but won't show the project.
 */
export async function connect(project: Project, deps: ConnectDeps): Promise<Connection | Disconnected> {
  const cli = FORGE_CLI[project.forge];
  const canSignIn = project.forge === 'github' && project.host === 'github.com' && deps.githubSession !== null;
  const runsPath = project.forge === 'github' ? githubRunsPath : gitlabRunsPath;
  const list = runsPath(project);
  // A login is tried on the first of these; the other then needn't wait for it.
  const paths = [runsPath(project, { few: true }), list];
  let refused: ForgeError | null = null;

  const attempt = async (send: Send, missing: Disconnected | null = null): Promise<Connection | null> => {
    try {
      const answers = new Map(paths.map(path => [path, send({ method: 'GET', path })]));
      // Whoever asks for it hears of a failure; of a refused login nobody does.
      for (const pending of answers.values()) pending.catch(() => {});
      const answer = await answers.get(paths[0])!;
      // The page to sign in on, of a server that shows nobody else anything.
      if (missing && project.forge === 'gitlab' && !answer.trimStart().startsWith('[')) return null;
      return { missing, send: startingWith(answers, list, send) };
    } catch (err) {
      // Another request says so again; this way the user hears how to sign in,
      // which ends it.
      if (missing && err instanceof ForgeError && err.kind === 'rate-limited') return { missing, send };
      // Many a company's GitLab turns away whoever isn't signed in, each its own way.
      if (missing && err instanceof ForgeError && project.forge === 'gitlab') return null;
      if (!(err instanceof ForgeError) || !['unauthorized', 'forbidden', 'not-found', 'expired'].includes(err.kind)) throw err;
      // A login that works but doesn't see the project: another may.
      if (!missing && err.kind !== 'unauthorized') refused ??= err;
      return null;
    }
  };
  const withLogin = (auth: AuthHeader, missing?: Disconnected) => attempt(httpSend(project, auth, deps.createRequest()), missing);

  const editor = canSignIn ? editorLogin(deps.githubSession?.(false)) : Promise.resolve(null);
  const withEditor = async () => {
    const token = await editor;
    return token ? withLogin(bearer(token)) : null;
  };
  const late = await isLate(editor, SESSION_WAIT_MS);
  if (!late) {
    const found = await withEditor();
    if (found) return found;
  }

  const signedIn = await deps.runCli(cli, project.forge === 'github' ? ['auth', 'token', '--hostname', project.host] : ['auth', 'status', '--hostname', project.host]);
  if (signedIn !== 'missing' && signedIn.code === 0) {
    const found = project.forge === 'gitlab'
      ? await attempt(glabSend(project.host, deps.runCli))
      : await withLogin(bearer(signedIn.stdout.trim()));
    if (found) return found;
  }

  if (late) {
    const found = await withEditor();
    if (found) return found;
  }

  const saved = await deps.savedLogin(project.webUrl);
  if (saved) {
    // GitLab takes an OAuth token one way and a personal access token the other.
    const ways: AuthHeader[] = [bearer(saved.password), ...(project.forge === 'gitlab' ? [{ 'PRIVATE-TOKEN': saved.password }] : [])];
    for (const auth of ways) {
      const found = await withLogin(auth);
      if (found) return found;
    }
  }

  const missing = { cli, installed: signedIn !== 'missing', canSignIn };
  const open = await withLogin(null, missing);
  if (open) return open;
  if (refused) throw refused;
  return missing;
}
