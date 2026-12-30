import type { GitService } from '../git/git-service';
import { hostActions } from '../host/host-actions';
import { runCli } from '../pipelines/cli';
import { connect, type Connection, type Disconnected } from '../pipelines/credentials';
import { githubApi } from '../pipelines/github';
import { gitlabApi } from '../pipelines/gitlab';
import { createConditionalRequest, ForgeError } from '../pipelines/http';
import type { IsTag, PipelineApi, Project } from '../pipelines/types';

export type ConnectTo = (project: Project, git: GitService) => Promise<Connection | Disconnected>;

/** Connect with the logins this machine, and the repository's, have. */
export const connectHere: ConnectTo = (project, git) => connect(project, {
  githubSession: hostActions().githubSession,
  runCli,
  savedLogin: url => git.savedLogin(url),
  createRequest: createConditionalRequest,
});

export function apiFor(project: Project, { send }: Connection, isTag: IsTag): PipelineApi {
  return project.forge === 'github' ? githubApi(project, send, isTag) : gitlabApi(project, send, isTag);
}

/** The login found for each project, looked for once; in memory only. */
export class PipelineConnections {
  private readonly found = new Map<string, Promise<Connection | Disconnected>>();

  constructor(private readonly connectTo: ConnectTo) {}

  get(project: Project, git: GitService): Promise<Connection | Disconnected> {
    const known = this.found.get(project.webUrl);
    if (known) return known;
    const connecting = this.connectTo(project, git);
    this.found.set(project.webUrl, connecting);
    // A failure (offline) says nothing about the logins: look again next time.
    connecting.catch(() => { if (this.found.get(project.webUrl) === connecting) this.drop(project); });
    return connecting;
  }

  drop(project: Project): void {
    this.found.delete(project.webUrl);
  }

  /** Do something with the project's login. One that has run out is dropped,
   *  and with an attempt left it goes on with the next. */
  async use<T>(project: Project, git: GitService, use: (connection: Connection | Disconnected) => Promise<T>, attempts = 2): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const connection = await this.get(project, git);
      try {
        return await use(connection);
      } catch (err) {
        if (!('send' in connection) || !(err instanceof ForgeError) || err.kind !== 'unauthorized') throw err;
        this.drop(project);
        if (attempt >= attempts) throw err;
      }
    }
  }
}
