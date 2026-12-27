import type { GitService } from '../git/git-service';
import type { BranchData } from '../git/types';
import { hostActions } from '../host/host-actions';
import { cliInstallCommand, cliLoginCommand } from '../pipelines/cli';
import type { Connection, Disconnected } from '../pipelines/credentials';
import { assertHash } from '../pipelines/graphql';
import { ForgeError } from '../pipelines/http';
import { RunList, type RunPage } from '../pipelines/run-list';
import { assertFilter, RunSearch } from '../pipelines/run-search';
import { HELD_MS, isSearching, nextPollDelay, PUBLIC_MS } from '../pipelines/schedule';
import { goesOn } from '../pipelines/status';
import { TextSearch } from '../pipelines/text-search';
import type { CliName, JobAction, JobLogText, LoginOffer, PipelineApi, PipelineJob, PipelineProblem, PipelineRun, PipelinesData, Project, RerunScope, RunsFilter } from '../pipelines/types';
import { runInBackground } from '../utils/background';
import { readCommitLinkSettings, readShowPipelineStatus } from '../utils/config';
import { t } from '../utils/l10n';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';
import { SequenceGuard } from '../utils/sequence-guard';
import { apiFor, connectHere, PipelineConnections, type ConnectTo } from './pipeline-connections';
import { PipelineDetails } from './pipeline-details';
import { defaultPipelineRemote, movedRefs, refNames, pushedTip, readPipelineRemotes, remoteState, tagTest, type PipelineRemotes } from './pipeline-target';
import { fetchBranchData } from './ref-data';

export interface PipelinesHost {
  readonly gitService: GitService;
  readonly panel: { readonly visible: boolean };
  post(msg: ExtensionMessage): void;
}

/** Between two looks nobody asked for (the panel shown again, a fetch). */
const MIN_GAP_MS = 5_000;
/** After a rate limit that doesn't say when it ends. */
const RATE_LIMIT_MS = 60_000;
/** GitHub's limits are per hour; a later time is a server's mistake. */
const MAX_RATE_LIMIT_MS = 3_600_000;
/** Pushed commits that are followed. */
const MAX_PUSHED = 5;
/** Commits asked for by hash in one look for their runs on older pages. */
const MAX_UNHEARD = 3;
/** As many as the webview asks for at once. */
const MAX_FOUND = 100;
/** The forge's clock may be behind this one. */
const CLOCK_SKEW_MS = 120_000;

/** A push, or a run started again, whose new run is looked for. */
interface Search {
  at: number;
  /** Its commits; empty when any new run will do. */
  hashes: readonly string[];
  /** The run that was started again. */
  rerun?: string;
  /** How the runs known by then stood. */
  before: ReadonlyMap<string, string>;
  seen: boolean;
}

/** What belongs to one repository; replaced as a whole on a switch. */
interface RepoState {
  refs: BranchData | null;
  graphShown: boolean;
  remotes: { key: string; read: Promise<PipelineRemotes> } | null;
  /** The remote the user picked. */
  chosen: string | null;
  /** The one shown, once it has answered. */
  shown: { remote: string; project: Project; connection: Connection | null } | null;
  list: RunList;
  /** While only the very latest runs are here: see PipelinesData. */
  coveredFrom: string | null;
  /** The list the very latest were asked for, which is done once. */
  peeked: RunList | null;
  /** What the user looks for among all runs. */
  finding: { key: string; search: RunSearch | TextSearch } | null;
  /** The runs found that way. */
  found: Map<string, PipelineRun>;
  problem: PipelineProblem | undefined;
  /** An older commit opened from the graph, whose runs join the list. */
  opened: string | null;
  /** More pages asked for than the list has. */
  wantMore: boolean;
  tip: { short: string; hash: string } | null;
  pushed: string[];
  search: Search | null;
  posted: string;
  /** The user waits for an answer, also when nothing changed. */
  asked: boolean;
  /** Why there is no connection. */
  missing: Disconnected | null;
  loadedAt: number;
  /** Looks going on. */
  loading: number;
  /** When it last asked for older runs that wait for somebody. */
  heldAt: number;
}

const newState = (): RepoState => ({
  refs: null, graphShown: false, remotes: null, chosen: null, shown: null, list: new RunList(), coveredFrom: null, peeked: null, finding: null, found: new Map(), problem: undefined, opened: null, wantMore: false,
  tip: null, pushed: [], search: null, posted: '', asked: false, missing: null, loadedAt: 0, loading: 0, heldAt: 0,
});

const standing = (run: PipelineRun) => `${run.startedAt} ${run.state}`;

function isNewRun(run: PipelineRun, { at, hashes, rerun, before }: Search): boolean {
  if (before.get(run.id) === standing(run)) return false;
  if (run.id === rerun) return true;
  return Date.parse(run.startedAt) > at - CLOCK_SKEW_MS && !before.has(run.id) && (hashes.length === 0 || hashes.includes(run.hash));
}

function loginOffer({ cli, installed, canSignIn }: Disconnected, host: string): LoginOffer {
  return {
    canSignIn,
    cli: { name: cli, installed, install: cliInstallCommand(cli), login: cliLoginCommand(cli, host) },
    canRunInTerminal: hostActions().runInTerminal !== null,
  };
}

/** Follows the pipelines of the repository the panel shows, as long as
 *  something on screen shows them. */
export class PanelPipelines {
  private state = newState();
  private readonly loads = new SequenceGuard();
  private readonly connections: PipelineConnections;
  private readonly details = new PipelineDetails();
  /** Whether a login may run pipelines again; false while it is asked. */
  private readonly mayChange = new WeakMap<Connection, boolean>();
  /** Per host: when it takes requests again. */
  private readonly blocked = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** When a look somebody else asked for is due. A look already going on may
   *  have started too early to count. */
  private dueAt: number | null = null;
  private inView = false;
  private disposed = false;

  constructor(private readonly host: PipelinesHost, connectTo: ConnectTo = connectHere) {
    this.connections = new PipelineConnections(connectTo);
  }

  /** Whether anything on screen shows pipelines. */
  private get wanted(): boolean {
    return !this.disposed && this.host.panel.visible && (this.inView || readShowPipelineStatus());
  }

  // --- What makes it look ---

  /** The refs were read. `asked`: by a refresh the user asked for. */
  onRefs(refs: BranchData, asked = false): void {
    const { state } = this;
    const before = state.refs;
    const moved = !before || remoteState(before) !== remoteState(refs);
    state.refs = refs;
    if (before) runInBackground(this.expectMoved(state, movedRefs(before, refs)), 'pipeline status');
    if (!state.graphShown && !this.inView) {
      // Whatever is wrong shows once the runs are asked for.
      this.connectEarly(state).catch(() => {});
      return;
    }
    if (asked) {
      state.asked = true;
      this.lookUnlessFirst();
    }
    else if (moved) this.lookSoon();
  }

  /** Find the login while the graph is still being read. */
  private async connectEarly(state: RepoState): Promise<void> {
    if (!this.wanted || !state.refs) return;
    const { projects } = await this.remotes(state);
    const remote = defaultPipelineRemote(state.refs, [...projects.keys()]);
    const project = remote !== null && projects.get(remote);
    if (project && state === this.state) await this.connections.get(project, this.host.gitService);
  }

  /** The graph is drawn: nothing here may hold it up. */
  onGraphShown(): void {
    if (this.state.graphShown) return;
    this.state.graphShown = true;
    if (this.state.refs) this.lookUnlessFirst();
  }

  onVisibility(): void {
    if (this.wanted && (this.state.graphShown || this.inView)) this.lookSoon();
    else this.stopTimer();
  }

  setInView(inView: boolean): void {
    if (this.inView === inView) return;
    this.inView = inView;
    if (!inView) {
      this.schedule(this.state);
      return;
    }
    const { shown } = this.state;
    // The user may have signed in elsewhere since.
    if (shown && !shown.connection && !this.firstLook) this.connections.drop(shown.project);
    this.lookUnlessFirst();
  }

  /** The page was loaded, maybe again: it knows nothing and shows the graph. */
  onWebviewReady(): void {
    this.setInView(false);
    this.state.posted = '';
  }

  onSettingChanged(): void {
    this.state.remotes = null;
    this.look();
  }

  /** `refs` were pushed; none when it can't be said which (all tags). */
  async onPushed(refs: string[]): Promise<void> {
    const { state } = this;
    const at = Date.now();
    this.expect(state, { at, hashes: await this.host.gitService.commitHashes(refs) });
  }

  /** Look for the runs of refs that moved, maybe by a push in a terminal: the
   *  forge starts them only after that. */
  private async expectMoved(state: RepoState, refs: string[]): Promise<void> {
    if (refs.length === 0) return;
    const at = Date.now();
    // After a fetch of many, any new run will do.
    const hashes = refs.length <= MAX_PUSHED ? await this.host.gitService.commitHashes(refs) : [];
    const { search } = state;
    // Pushed from here: that search knows better what it is for.
    const covered = search !== null && at - search.at < CLOCK_SKEW_MS
      && (search.hashes.length > 0 ? hashes.length > 0 && hashes.every(hash => search.hashes.includes(hash)) : !search.seen);
    if (!covered) this.expect(state, { at, hashes }, []);
  }

  /** What would sign in to the remote on screen; null once signed in. */
  get missing(): { cli: CliName; host: string } | null {
    const { missing, shown } = this.state;
    const cli = (missing ?? shown?.connection?.missing)?.cli;
    return cli && shown ? { cli, host: shown.project.host } : null;
  }

  /** Look for a login again. */
  async reconnect(): Promise<void> {
    const { shown } = this.state;
    if (shown) {
      this.connections.drop(shown.project);
      // A limit was the last login's.
      this.blocked.delete(shown.project.host);
    }
    await this.load({});
  }

  /** Start over for another repository. */
  reset(): void {
    this.state = newState();
    this.loads.invalidate();
    this.dueAt = null;
    this.stopTimer();
  }

  dispose(): void {
    this.disposed = true;
    this.reset();
  }

  // --- When it looks ---

  /** Whether the first look is still going on. */
  private get firstLook(): boolean {
    const { loading, list, coveredFrom } = this.state;
    return loading > 0 && (list.runs.length === 0 || coveredFrom !== null);
  }

  /** The first look's answer is as good, and starting over would take longer. */
  private lookUnlessFirst(): void {
    if (!this.firstLook) this.look();
  }

  private look(): void {
    runInBackground(this.load(), 'pipeline status');
  }

  /** Look now, or as soon as enough time has passed since the last look. */
  private lookSoon(): void {
    const { state } = this;
    if (!this.wanted) return;
    const gap = state.shown?.connection?.missing ? PUBLIC_MS : MIN_GAP_MS;
    const wait = state.loadedAt + gap - Date.now();
    if (wait <= 0) this.look();
    else {
      this.dueAt = Date.now() + wait;
      this.setTimer(wait);
    }
  }

  private stopTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private setTimer(delay: number): void {
    this.stopTimer();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.look();
    }, delay);
  }

  private schedule(state: RepoState): void {
    this.stopTimer();
    if (state !== this.state) return;
    const due = this.wanted && this.dueAt !== null ? Math.max(0, this.dueAt - Date.now()) : null;
    const next = this.nextLook(state);
    if (due !== null || next !== null) this.setTimer(Math.min(due ?? Infinity, next ?? Infinity));
  }

  /** Milliseconds until what is followed here needs another look. */
  private nextLook(state: RepoState): number | null {
    if (!state.shown) return null;
    const { connection, project } = state.shown;
    const blockedUntil = this.blocked.get(project.host) ?? null;
    // Without a login there is nothing to follow; after a limit it looks again.
    if (!connection && blockedUntil === null) return null;
    const mine = new Set([...state.pushed, state.tip?.hash]);
    const active = state.list.runs.filter(goesOn);
    const problem = state.problem?.kind;
    return nextPollDelay({
      now: Date.now(),
      visible: this.wanted,
      signedIn: !connection?.missing,
      view: this.inView ? 'tab' : 'graph',
      active: active.some(run => mine.has(run.hash)) ? 'mine' : active.length > 0 ? 'others' : 'none',
      pushedAt: state.search?.at ?? null,
      newRunSeen: state.search?.seen ?? false,
      refused: problem === 'unauthorized' || problem === 'forbidden' || problem === 'not-found',
      blockedUntil,
    });
  }

  /** Follow what was started just now until its run shows up. */
  private expect(state: RepoState, { at, hashes, rerun }: Pick<Search, 'at' | 'hashes' | 'rerun'>, own = hashes): void {
    if (state !== this.state) return;
    state.pushed = [...new Set([...own, ...state.pushed])].slice(0, MAX_PUSHED);
    state.search = { at, hashes, rerun, before: new Map(state.list.runs.map(run => [run.id, standing(run)])), seen: false };
    this.schedule(state);
  }

  // --- Looking ---

  /**
   * Ask for the latest runs and post them if they changed. `remote` shows
   * another remote from now on, `more` loads one more page and `hash` adds the
   * runs of a commit. What the user asked for is always answered.
   */
  async load(request: { remote?: string; more?: boolean; hash?: string } | null = null): Promise<void> {
    const { state } = this;
    if (request) state.asked = true;
    if (request?.more) state.wantMore = true;
    if (request?.hash !== undefined) state.opened = assertHash(request.hash);
    if (!this.wanted) return;
    state.loading++;
    try {
      await this.loadNow(state, request?.remote);
    } finally {
      state.loading--;
    }
  }

  private async loadNow(state: RepoState, picked: string | undefined): Promise<void> {
    this.stopTimer();
    this.dueAt = null;
    const ticket = this.loads.issue();
    const current = () => state === this.state && this.loads.isCurrent(ticket) && !this.disposed;

    state.refs ??= await fetchBranchData(this.host.gitService);
    const { projects, otherHost } = await this.remotes(state);
    if (picked !== undefined) {
      if (!projects.has(picked)) throw new Error('Not a remote with pipelines');
      state.chosen = picked;
    }
    if (!current()) return;
    state.loadedAt = Date.now();
    const names = [...projects.keys()];
    const remote = state.chosen !== null && projects.has(state.chosen) ? state.chosen : defaultPipelineRemote(state.refs, names);
    const project = remote !== null && projects.get(remote);
    if (!project) {
      state.shown = null;
      this.post(state, { remotes: names, remote: null, ...(otherHost ? { state: 'unsupported', host: otherHost } : { state: 'no-remote' }) });
      return;
    }
    if (state.shown?.project.webUrl !== project.webUrl) {
      state.list = new RunList();
      state.coveredFrom = null;
      state.finding = null;
      state.found.clear();
      state.problem = undefined;
      if (state.shown) state.opened = null;
      state.wantMore = false;
      state.missing = null;
      state.shown = { remote, project, connection: null };
    }
    state.shown = { ...state.shown, remote, project, connection: state.shown?.connection ?? null };

    const until = this.blocked.get(project.host) ?? 0;
    if (state.shown.connection) state.missing = null;
    if (until <= Date.now()) {
      this.blocked.delete(project.host);
      // Whoever waits for the first runs needn't wait for those of a commit too.
      const showFirst = (connection: Connection, first: RunPage, few: boolean) => {
        const waiting = state.list.runs.length === 0 || (!few && state.coveredFrom !== null);
        if (!current() || !waiting || state.opened !== null || first.runs.length === 0) return;
        state.list.update([first], []);
        state.coveredFrom = few && first.hasMore ? first.runs.at(-1)!.startedAt : null;
        state.shown = { remote, project, connection };
        state.missing = null;
        state.problem = undefined;
        this.postState(state, names);
      };
      try {
        const answer = await this.ask(state, project, showFirst);
        if (!current()) return;
        if ('pages' in answer) {
          state.list.update(answer.pages, answer.byCommit, answer);
          state.coveredFrom = null;
          for (const run of state.list.runs) if (state.found.has(run.id)) state.found.set(run.id, run);
          state.shown = { remote, project, connection: answer.connection };
          state.missing = null;
          state.wantMore = false;
          const { search } = state;
          if (search && !search.seen) search.seen = state.list.runs.some(run => isNewRun(run, search));
        } else {
          state.missing = answer;
          state.shown = { remote, project, connection: null };
        }
        state.problem = undefined;
      } catch (err) {
        if (!current()) return;
        state.problem = this.problemOf(err, project);
      }
    }
    this.postState(state, names);
    if (this.inView && !state.missing) this.host.post({ type: 'pipelinesPolled' });
    if (this.inView) runInBackground(this.askMayChange(state, names), 'pipeline permissions');
    this.schedule(state);
  }

  /** Ask once per login whether it may run pipelines again and cancel them. */
  private async askMayChange(state: RepoState, names: string[]): Promise<void> {
    const { project, connection } = state.shown ?? {};
    if (!project || !connection || connection.missing || state.problem || this.mayChange.has(connection)) return;
    this.mayChange.set(connection, false);
    try {
      this.mayChange.set(connection, await apiFor(project, connection, tagTest(() => state.refs)).mayChange());
    } catch (err) {
      // The next look asks again.
      this.mayChange.delete(connection);
      logWarning('reading the permissions for pipelines failed', err);
      return;
    }
    if (state === this.state && state.shown?.connection === connection && this.mayChange.get(connection)) this.postState(state, names);
  }

  private problemOf(err: unknown, project: Project): PipelineProblem {
    if (!(err instanceof ForgeError)) {
      logWarning('reading the pipelines failed', err);
      return { kind: 'failed' };
    }
    if (err.kind !== 'rate-limited') return { kind: err.kind };
    const until = Math.min(err.resetAt ?? Date.now() + RATE_LIMIT_MS, Date.now() + MAX_RATE_LIMIT_MS);
    this.blocked.set(project.host, until);
    return { kind: err.kind, until };
  }

  /** The remotes with pipelines, read again only when they or the preferred one changed. */
  private remotes(state: RepoState): Promise<PipelineRemotes> {
    const { remotes = [], preferredRemote } = state.refs ?? {};
    const key = JSON.stringify([remotes, preferredRemote]);
    if (state.remotes?.key !== key) {
      state.remotes = { key, read: readPipelineRemotes(this.host.gitService, remotes.map(r => r.name), preferredRemote, readCommitLinkSettings().forgeHosts) };
    }
    return state.remotes.read;
  }

  /** Do something with the project's login. One that has run out is dropped,
   *  and with an attempt left it goes on with the next. */
  private async withLogin<T>(project: Project, use: (connection: Connection | Disconnected) => Promise<T>, attempts = 2): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const connection = await this.connections.get(project, this.host.gitService);
      try {
        return await use(connection);
      } catch (err) {
        if (!('send' in connection) || !(err instanceof ForgeError) || err.kind !== 'unauthorized') throw err;
        this.connections.drop(project);
        if (attempt >= attempts) throw err;
      }
    }
  }

  private ask(state: RepoState, project: Project, showFirst: (connection: Connection, first: RunPage, few: boolean) => void) {
    return this.withLogin(project, async connection => {
      if (!('send' in connection)) return connection;
      // Also when it then fails: it says how to sign in.
      if (state.shown?.project === project) state.shown = { ...state.shown, connection };
      return { connection, ...await this.askRuns(state, apiFor(project, connection, tagTest(() => state.refs)), !connection.missing, (first, few) => showFirst(connection, first, few)) };
    });
  }

  private async askRuns(state: RepoState, api: PipelineApi, signedIn: boolean, showFirst: (first: RunPage, few: boolean) => void) {
    const { list } = state;
    let done = false;
    if (list.runs.length === 0 && state.peeked !== list) {
      state.peeked = list;
      // The whole page says what is wrong.
      api.listRuns({ few: true }).then(few => { if (!done) showFirst(few, true); }).catch(() => {});
    }
    const [first, next, tip] = await Promise.all([
      api.listRuns({}),
      state.wantMore ? api.listRuns({ page: list.pages + 1 }) : null,
      this.tipHash(state),
    ]);
    done = true;
    const own = [tip, state.opened, ...state.pushed].filter((hash): hash is string => !!hash);
    // With older ones left out, some runs of a commit on the page may be
    // missing. Without a login there are too few requests to make sure.
    const listed = new Set(first.hasMore && signedIn ? [] : first.runs.map(run => run.hash));
    const { search } = state;
    const isSearched = (hash: string) => search !== null && isSearching(Date.now(), search.at, search.seen) && (search.hashes.length === 0 || search.hashes.includes(hash));
    const unsettled = own.filter(hash => !listed.has(hash) && (state.asked || isSearched(hash) || !list.isSettled(hash)));
    const held = state.asked || Date.now() - state.heldAt >= HELD_MS;
    if (held) state.heldAt = Date.now();
    // They join the list to be followed.
    const found = [...state.found.values()].filter(run => goesOn(run) && !list.get(run.id) && !first.runs.some(({ id }) => id === run.id));
    const unheard = [...new Set([...list.unheard(first.runs, held), ...found].map(run => run.hash))].slice(0, signedIn ? MAX_UNHEARD : 1);
    const asked = [...new Set([...unsettled, ...unheard])];
    if (asked.length > 0) showFirst(first, false);
    const byCommit = await Promise.all(asked.map(hash => api.listRuns({ hash })));
    return { pages: next ? [first, next] : [first], byCommit: byCommit.flatMap(page => page.runs), asked, own };
  }

  /** The full hash of the last pushed commit of the current branch. */
  private async tipHash(state: RepoState): Promise<string | null> {
    const tip = state.refs && pushedTip(state.refs);
    if (!tip) state.tip = null;
    else if (state.tip?.short !== tip.hash) {
      const [hash] = await this.host.gitService.commitHashes([tip.ref]);
      state.tip = hash ? { short: tip.hash, hash } : null;
    }
    return state.tip?.hash ?? null;
  }

  /** Post the runs of commits on screen that the list doesn't go back to. A
   *  failure here leaves the list be: it has its own limits. */
  async findRuns(remote: string, hashes: string[]): Promise<void> {
    const { state } = this;
    const asked = hashes.slice(0, MAX_FOUND).map(assertHash);
    const { shown } = state;
    let runs: PipelineRun[] | null = null;
    if (shown?.remote === remote && (this.blocked.get(shown.project.host) ?? 0) <= Date.now()) {
      try {
        runs = await this.withApi(state, remote, api => api.runsOfCommits(asked));
      } catch (err) {
        logWarning('reading the pipelines of older commits failed', err);
      }
    }
    if (state === this.state) this.host.post({ type: 'commitPipelines', payload: { remote, hashes: asked, runs } });
  }

  /** Look among all of a remote's runs, which the list has only the latest of. */
  async search(remote: string, asked: RunsFilter, more: boolean): Promise<RunPage & { failed?: PipelineProblem }> {
    const { state } = this;
    const filter = assertFilter(asked);
    const key = JSON.stringify([remote, filter]);
    let of: Project | null = null;
    try {
      const page = await this.withApi(state, remote, async (api, project) => {
        of = project;
        const until = this.blocked.get(project.host) ?? 0;
        if (until > Date.now()) throw new ForgeError('rate-limited', project.host, until);
        const search = more && state.finding?.key === key ? state.finding.search : await this.newSearch(state, remote, api, filter);
        if (search instanceof TextSearch) await search.next(api);
        else await search.next(query => api.listRuns(query));
        state.finding = { key, search };
        return search.page;
      });
      if (state.shown?.remote === remote) for (const run of page.runs) state.found.set(run.id, run);
      return page;
    } catch (err) {
      return { runs: [], hasMore: false, failed: of ? this.problemOf(err, of) : { kind: 'failed' } };
    }
  }

  private async newSearch(state: RepoState, remote: string, api: PipelineApi, filter: RunsFilter): Promise<RunSearch | TextSearch> {
    if (!filter.text) return new RunSearch(api.queriesFor(filter));
    const commits = await this.host.gitService.searchSubjects(filter.text);
    return new TextSearch(api, { filter, commits, names: state.refs ? refNames(state.refs, remote) : [], listed: state.list });
  }

  // --- Telling the webview ---

  private postState(state: RepoState, remotes: string[]): void {
    if (!state.shown) return;
    const { missing } = state;
    const { remote, project: { forge, host, webUrl }, connection } = state.shown;
    if (missing) {
      this.post(state, { remotes, remote, state: 'disconnected', forge, host, webUrl, login: loginOffer(missing, host) });
      return;
    }
    this.post(state, {
      remotes, remote, state: 'ready', forge, host, webUrl, login: connection?.missing ? loginOffer(connection.missing, host) : null,
      mayChange: connection !== null && (this.mayChange.get(connection) ?? false),
      runs: state.list.runs, hasMore: state.list.hasMore && state.coveredFrom === null, ...(state.coveredFrom !== null && { coveredFrom: state.coveredFrom }), ...(state.problem && { problem: state.problem }),
    });
  }

  private post(state: RepoState, payload: PipelinesData): void {
    const text = JSON.stringify(payload);
    if (text === state.posted && !state.asked) return;
    state.asked = false;
    state.posted = text;
    this.host.post({ type: 'pipelinesData', payload });
  }

  // --- One run ---

  /** Use the API of a remote the webview named. */
  private async withApi<T>(state: RepoState, remote: string, use: (api: PipelineApi, project: Project) => Promise<T>, attempts?: number): Promise<T> {
    const project = (await this.remotes(state)).projects.get(remote);
    if (!project) throw new Error('Not a remote with pipelines');
    return this.withLogin(project, connection => {
      if (!('send' in connection)) throw new ForgeError('unauthorized', project.host);
      return use(apiFor(project, connection, tagTest(() => state.refs)), project);
    }, attempts);
  }

  private listed(state: RepoState, remote: string, runId: string): PipelineRun | undefined {
    return state.shown?.remote === remote ? state.list.get(runId) ?? state.found.get(runId) : undefined;
  }

  async jobs(remote: string, runId: string): Promise<PipelineJob[]> {
    const { state } = this;
    return this.withApi(state, remote, (api, project) => this.details.jobs(api, project.webUrl, runId, this.listed(state, remote, runId)));
  }

  async log(remote: string, jobId: string): Promise<JobLogText> {
    return this.withApi(this.state, remote, (api, project) => this.details.log(api, project.webUrl, jobId));
  }

  /** Run a pipeline again and follow it. */
  async rerun(remote: string, runId: string, scope: RerunScope): Promise<void> {
    if (scope !== 'failed' && scope !== 'all') throw new Error('Unknown rerun scope');
    await this.change(remote, runId, async (api, run) => { await api.rerun(run, scope); });
  }

  async cancel(remote: string, runId: string): Promise<void> {
    await this.change(remote, runId, api => api.cancel(runId));
  }

  /** Run one job again, or cancel it, and follow its pipeline. */
  async changeJob(remote: string, runId: string, jobId: string, action: JobAction): Promise<void> {
    if (action !== 'rerun' && action !== 'cancel') throw new Error('Unknown job action');
    await this.change(remote, runId, api => api.changeJob(jobId, action));
  }

  private async change(remote: string, runId: string, act: (api: PipelineApi, run: PipelineRun) => Promise<void>): Promise<void> {
    const { state } = this;
    const run = this.listed(state, remote, runId);
    if (!run) throw new Error(t('pipelineGone'));
    const at = Date.now();
    // Not sent again with another login: it may have done part of its work.
    await this.withApi(state, remote, async (api, project) => {
      await act(api, run);
      this.details.forget(project.webUrl, runId);
    }, 1);
    // The forge takes a moment to say so: look until it does. A new pipeline
    // on GitLab can be of another commit.
    this.expect(state, { at, hashes: [], rerun: runId }, [run.hash]);
    if (state === this.state) this.look();
  }
}
