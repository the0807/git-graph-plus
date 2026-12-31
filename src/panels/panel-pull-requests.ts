import type { GitService } from '../git/git-service';
import type { BranchData } from '../git/types';
import { mainRemote } from '../git/upstream-ref';
import { ForgeError } from '../pipelines/http';
import { requestApi } from '../pipelines/pull-requests';
import { PUBLIC_MS, rateLimitEnd } from '../pipelines/schedule';
import { isOver } from '../pipelines/request-state';
import type { ForgeRequest, PlacedRequest, Project, RequestApi, RequestNote } from '../pipelines/types';
import { runInBackground } from '../utils/background';
import { readCommitLinkSettings, readShowPullRequests } from '../utils/config';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';
import { SequenceGuard } from '../utils/sequence-guard';
import type { PanelAttention } from './panel-attention';
import type { PipelineConnections } from './pipeline-connections';
import { RemoteReader, remoteState } from './pipeline-target';

export interface PullRequestsHost {
  readonly gitService: GitService;
  readonly panel: { readonly visible: boolean };
  readonly attention: Pick<PanelAttention, 'away'>;
  post(msg: ExtensionMessage): void;
}

/** Between two looks nobody asked for (the panel shown again, a fetch). */
const MIN_GAP_MS = 5_000;
const INTERVAL_MS = 30_000;
/** The same while the user is in another app. */
const AWAY_INTERVAL_MS = 120_000;
/** Without a login GitHub allows few requests, which the pipelines take too. */
const PUBLIC_INTERVAL_MS = 300_000;
/** Repositories asked: the main one, and forks of it. */
const MAX_PROJECTS = 4;
/** As many as the webview asks for at once. */
const MAX_FOUND = 100;
const MAX_REVIEWS = 40;

/** What belongs to one repository; replaced as a whole on a switch. */
interface RepoState {
  refs: BranchData | null;
  graphShown: boolean;
  remotes: RemoteReader;
  /** The last answer of each repository, by its URL. */
  open: Map<string, ForgeRequest[]>;
  /** Those that are asked by branch. */
  searchable: Set<string>;
  /** Those asked without a login, by their URL: when they were, and when they
   *  are to be again. The others don't wait for them. */
  anonymous: Map<string, { askedAt: number; dueAt: number }>;
  /** Some are asked with a login. */
  signedIn: boolean;
  /** What the forge calls each repository, by its URL: a remote can still have
   *  the name from before it was renamed or moved. */
  names: Map<string, string>;
  /** What the reviews of a request said, by its URL, as long as it doesn't change. */
  reviews: Map<string, { updatedAt: string; note: RequestNote | null }>;
  posted: string;
  loadedAt: number;
}

const newState = (): RepoState => ({
  refs: null, graphShown: false, remotes: new RemoteReader(), open: new Map(), searchable: new Set(), anonymous: new Map(), signedIn: true, names: new Map(), reviews: new Map(), posted: '', loadedAt: 0,
});

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Follows the pull requests of the branches in the graph while it is in view.
 *  Whatever fails leaves what is known: the graph says nothing about it. */
export class PanelPullRequests {
  private state = newState();
  private readonly looks = new SequenceGuard();
  /** Per host: when it takes requests again. */
  private readonly blocked = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(private readonly host: PullRequestsHost, private readonly connections: PipelineConnections) {}

  private get wanted(): boolean {
    return !this.disposed && this.host.panel.visible && this.state.graphShown && this.state.refs !== null && readShowPullRequests();
  }

  /** The refs were read. `asked`: by a refresh the user asked for. */
  onRefs(refs: BranchData, asked = false): void {
    const { state } = this;
    const moved = !state.refs || remoteState(state.refs) !== remoteState(refs);
    state.refs = refs;
    if (asked) this.look(true);
    else if (moved) this.lookSoon();
  }

  /** The graph is drawn: nothing here may hold it up. */
  onGraphShown(): void {
    if (this.state.graphShown) return;
    this.state.graphShown = true;
    this.look();
  }

  onVisibility(): void {
    if (this.wanted) this.lookSoon();
    else clearTimeout(this.timer);
  }

  /** The user is back, maybe from the browser, where they opened or merged one. */
  onWindowFocus(): void {
    this.lookSoon();
  }

  /** The page was loaded, maybe again: it knows nothing. */
  onWebviewReady(): void {
    this.state.posted = '';
  }

  onSettingChanged(): void {
    if (this.wanted) this.look(true);
    else clearTimeout(this.timer);
  }

  /** Start over for another repository. */
  reset(): void {
    this.state = newState();
    this.looks.invalidate();
    clearTimeout(this.timer);
  }

  dispose(): void {
    this.disposed = true;
    this.reset();
  }

  /** `all`: those asked without a login too, due or not. */
  private look(all = false): void {
    if (this.wanted) runInBackground(this.load(all), 'pull requests');
  }

  /** Look now, or as soon as enough time has passed since the last look. */
  private lookSoon(): void {
    if (!this.wanted) return;
    const { state } = this;
    for (const times of state.anonymous.values()) times.dueAt = Math.min(times.dueAt, times.askedAt + PUBLIC_MS);
    // Without any to ask, only the remotes are read, for one that was added.
    const wait = state.signedIn || state.anonymous.size === 0 ? state.loadedAt + MIN_GAP_MS - Date.now() : this.untilDue(state);
    if (wait <= 0) this.look();
    else this.lookIn(wait);
  }

  /** Until the first of those without a login is to be asked again. */
  private untilDue({ anonymous }: RepoState): number {
    return Math.min(...[...anonymous.values()].map(({ dueAt }) => dueAt)) - Date.now();
  }

  private lookIn(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.look(), ms);
  }

  private async load(all: boolean): Promise<void> {
    const { state } = this;
    const ticket = this.looks.issue();
    const current = () => state === this.state && this.looks.isCurrent(ticket) && !this.disposed;
    clearTimeout(this.timer);
    state.loadedAt = Date.now();
    const projects = this.projects(state);
    const targets = this.targets(state, projects);
    const known = new Set(targets.map(project => project.webUrl));
    for (const url of state.open.keys()) if (!known.has(url)) state.open.delete(url);
    for (const url of state.searchable) if (!known.has(url)) state.searchable.delete(url);
    for (const url of state.anonymous.keys()) if (!known.has(url)) state.anonymous.delete(url);

    const askedAt = Date.now();
    const due = targets.filter(({ webUrl }) => all || (state.anonymous.get(webUrl)?.dueAt ?? 0) <= askedAt);
    const answers = await Promise.all(due.map(async project => {
      // Known without an answer too: a request that fails counts against the limit.
      let login: boolean | null = null;
      const answer = await this.ask(project, async (api, signedIn) => {
        login = signedIn;
        return { ...await api.listOpen(), searches: api.ofBranches !== null };
      });
      return { project, answer, login: login as boolean | null };
    }));
    if (!current()) return;
    for (const { project: { webUrl }, answer, login } of answers) {
      if (login === false) state.anonymous.set(webUrl, { askedAt, dueAt: askedAt + PUBLIC_INTERVAL_MS });
      else if (login) state.anonymous.delete(webUrl);
      if (!answer) continue;
      state.open.set(webUrl, answer.requests);
      if (answer.searches) state.searchable.add(webUrl);
      else state.searchable.delete(webUrl);
      if (answer.path) state.names.set(webUrl, answer.path);
    }
    state.signedIn = targets.some(({ webUrl }) => !state.anonymous.has(webUrl));
    this.postOpen(state, projects);
    if (targets.length > 0 && this.wanted) this.lookIn(state.signedIn ? (this.host.attention.away ? AWAY_INTERVAL_MS : INTERVAL_MS) : Math.max(0, this.untilDue(state)));
    // They take longer, and the icons needn't wait for them.
    if (await this.readReviews(state, projects, state.open) && current()) this.postOpen(state, projects);
  }

  /** The remotes whose forge can be asked. */
  private projects(state: RepoState): ReadonlyMap<string, Project> {
    return state.remotes.read(state.refs ?? {}, readCommitLinkSettings().forgeHosts).projects;
  }

  /** The repositories to ask, the main one first: a request is where it goes to,
   *  which for a fork's branch is another remote than the branch is on. */
  private targets(state: RepoState, projects: ReadonlyMap<string, Project>): Project[] {
    const main = projects.get(mainRemote([...projects.keys()], state.refs?.preferredRemote) ?? '');
    return [...new Map([...(main ? [main] : []), ...projects.values()].map(project => [project.webUrl, project])).values()].slice(0, MAX_PROJECTS);
  }

  /** Ask a project's forge; null when it can't be asked, or doesn't answer. */
  private async ask<T>(project: Project, use: (api: RequestApi, signedIn: boolean) => Promise<T>): Promise<T | null> {
    if ((this.blocked.get(project.host) ?? 0) > Date.now()) return null;
    try {
      return await this.connections.use(project, this.host.gitService, async connection =>
        ('send' in connection ? use(requestApi(project, connection.send, !connection.missing), !connection.missing) : null));
    } catch (err) {
      if (!(err instanceof ForgeError)) logWarning('reading the pull requests failed', err);
      else if (err.kind === 'rate-limited') this.blocked.set(project.host, rateLimitEnd(err));
      return null;
    }
  }

  /** On the remotes that have their branch: a fork's `main` isn't ours. */
  private place(state: RepoState, projects: ReadonlyMap<string, Project>, webUrl: string, requests: readonly ForgeRequest[]): PlacedRequest[] {
    const host = [...projects.values()].find(project => project.webUrl === webUrl)?.host;
    const remotes = [...projects].filter(([, project]) => project.host === host);
    const isOf = ({ path, webUrl: url }: Project, repo: string) => samePath(path, repo) || samePath(state.names.get(url) ?? path, repo);
    return requests.flatMap(({ repo, branch, number, title, url, state: standing, notes, hash }) => {
      const review = state.reviews.get(url)?.note;
      return remotes.filter(([, project]) => isOf(project, repo)).map(([remote]): PlacedRequest => ({
        remote, branch, number, title, url, state: standing, notes: review && !isOver(standing) ? [review, ...notes] : notes, hash,
      }));
    });
  }

  private postOpen(state: RepoState, projects: ReadonlyMap<string, Project>): void {
    const payload = { open: [...state.open].flatMap(([url, requests]) => this.place(state, projects, url, requests)), searches: state.searchable.size > 0 };
    const text = JSON.stringify(payload);
    if (text === state.posted) return;
    state.posted = text;
    this.host.post({ type: 'pullRequestsData', payload });
  }

  /** Read what the reviews of those here say, unless that is known. Returns
   *  whether anything new came of it. */
  private async readReviews(state: RepoState, projects: ReadonlyMap<string, Project>, lists: ReadonlyMap<string, readonly ForgeRequest[]>): Promise<boolean> {
    const news = await Promise.all(this.targets(state, projects).map(async project => {
      const unread = (lists.get(project.webUrl) ?? []).filter(request => !isOver(request.state)
        && state.reviews.get(request.url)?.updatedAt !== request.updatedAt
        && this.place(state, projects, project.webUrl, [request]).length > 0).slice(0, MAX_REVIEWS);
      if (unread.length === 0) return false;
      const reviews = await this.ask(project, async api => api.reviews?.(unread.map(request => request.number)) ?? null);
      if (!reviews) return false;
      for (const { url, number, updatedAt } of unread) state.reviews.set(url, { updatedAt, note: reviews.get(number) ?? null });
      return true;
    }));
    return news.includes(true);
  }

  /** Post the requests, merged and closed ones too, of branches on screen that
   *  no open one on the list is of. A branch is left out when a repository that
   *  may have one didn't answer: the webview keeps what it knows. */
  async find(branches: readonly { remote: string; branch: string }[]): Promise<void> {
    const { state } = this;
    const asked = branches.slice(0, MAX_FOUND).map(({ remote, branch }) => ({ remote: String(remote), branch: String(branch) }));
    const names = [...new Set(asked.map(({ branch }) => branch))];
    const projects = this.projects(state);
    const answers = await Promise.all(this.targets(state, projects).filter(({ webUrl }) => state.searchable.has(webUrl)).map(async project =>
      ({ webUrl: project.webUrl, found: await this.ask(project, async api => api.ofBranches?.(names) ?? null) })));
    const lists = new Map(answers.flatMap(({ webUrl, found }) => (found ? [[webUrl, found] as const] : [])));
    await this.readReviews(state, projects, lists);
    const goOn = await this.host.gitService.longLivedBranches();
    if (state !== this.state) return;
    // Whatever others go into goes on too, as a `staging`.
    for (const request of [...state.open.values()].flat()) goOn.add(request.base);
    const requests = [...lists].flatMap(([url, found]) => this.place(state, projects, url, found))
      .filter(request => asked.some(({ remote, branch }) => request.remote === remote && request.branch === branch))
      .filter(request => !isOver(request.state) || !goOn.has(request.branch));
    const failed = answers.some(({ found }) => !found);
    const known = failed && requests.length > 0
      ? asked.filter(({ remote, branch }) => requests.some(request => request.remote === remote && request.branch === branch)) : asked;
    this.host.post({ type: 'branchRequests', payload: { branches: known, requests: failed && requests.length === 0 ? null : requests } });
  }
}
