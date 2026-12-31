import type { GitService } from '../git/git-service';
import type { Commit, WorktreeInfo } from '../git/types';
import { worktreeRowHash } from '../git/uncommitted';
import { worktreeRows, type WorktreeChanges } from '../git/worktree-rows';
import { runInBackground } from '../utils/background';
import { readAutoRefresh, readShowWorktreeChanges } from '../utils/config';
import { logWarning } from '../utils/log';
import { mapLimit } from '../utils/map-limit';
import type { ExtensionMessage } from '../utils/message-bus';
import { samePath } from '../utils/path';
import { resolveRepoRelativePath } from '../utils/path-validation';
import type { EditorHost } from './open-in-editor';
import type { PanelAttention } from './panel-attention';

export interface WorktreeChangesHost {
  readonly gitService: GitService;
  readonly panel: { readonly visible: boolean };
  readonly attention: Pick<PanelAttention, 'away'>;
  readonly graph: { setWorktreeRows(rows: readonly Commit[]): void; showWorktreeRows(rows: readonly Commit[]): void };
  createGitService(repoPath: string): GitService;
  abbrev(ref: string): Promise<string>;
  post(msg: ExtensionMessage): void;
}

/** Another worktree, as a place to read and open files. */
export interface WorktreePlace extends EditorHost {
  readonly worktree: WorktreeInfo;
}

/** Between two looks at the files of other worktrees, which nothing watches:
 *  each can hold a `node_modules` of its own. */
export const LOOK_MS = 5_000;
/** The same while the user is in another app. */
export const AWAY_LOOK_MS = 30_000;
/** A look that takes long is followed by a break this many times as long. */
const REST_FACTOR = 10;
const LONGEST_REST_MS = 300_000;

/** Only a few: they share a disk, or a connection (4 shells to a server, which
 *  what the user does needs too). */
const READS_AT_ONCE = 2;

/** What belongs to one repository; replaced as a whole on a switch. */
interface RepoState {
  /** The open worktree's real path, once it was needed. */
  here: Promise<string> | null;
  others: WorktreeInfo[];
  changes: WorktreeChanges[];
  services: Map<string, GitService>;
  /** Those that can't be read, which is logged once. */
  unreadable: Set<string>;
  /** The row whose files the details panel asked for last. */
  viewed: string | null;
}

const newState = (): RepoState => ({ here: null, others: [], changes: [], services: new Map(), unreadable: new Set(), viewed: null });

/** Follows the uncommitted changes of the repository's other worktrees, while
 *  the graph is in view. */
export class PanelWorktreeChanges {
  private state = newState();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private looking = false;
  /** Asked for while a look was going on, which may have read too early. */
  private lookAgain = false;
  private lookedAt = -Infinity;
  /** The page shows the graph, not another of its views. */
  private inView = true;
  private disposed = false;

  constructor(private readonly host: WorktreeChangesHost) {}

  /** The worktrees as just read. The rows go along with the log that was read
   *  with them: call before that is posted. */
  async onWorktrees(worktrees: readonly WorktreeInfo[]): Promise<void> {
    const { state } = this;
    const others = await this.othersOf(state, worktrees);
    if (state !== this.state) return;
    state.others = others;
    // What isn't committed stays so when its worktree moves to another commit;
    // the look that follows says what a commit took.
    state.changes = state.changes.flatMap(({ worktree, ...read }) => {
      const now = others.find(({ path }) => path === worktree.path);
      return now ? [{ worktree: now, ...read }] : [];
    });
    this.host.graph.setWorktreeRows(this.rows(state));
    this.look();
  }

  onVisibility(): void {
    if (this.host.panel.visible) this.lookSoon();
    else this.stopTimer();
  }

  setInView(inView: boolean): void {
    if (this.inView === inView) return;
    this.inView = inView;
    if (inView) this.lookSoon();
    else this.stopTimer();
  }

  /** The user is back from another app. */
  onWindowFocus(): void {
    this.lookSoon();
  }

  onSettingChanged(): void {
    if (readShowWorktreeChanges()) this.look();
    else {
      this.stopTimer();
      this.state.changes = [];
      this.host.graph.showWorktreeRows([]);
    }
  }

  /** Start over for another repository. */
  reset(): void {
    this.state = newState();
    this.lookedAt = -Infinity;
    this.stopTimer();
  }

  dispose(): void {
    this.disposed = true;
    this.reset();
  }

  /** The worktree a row is about. Only one that git listed: a path from the
   *  webview could be any folder. */
  place(rowHash: string): WorktreePlace {
    const worktree = this.state.others.find(({ path }) => worktreeRowHash(path) === rowHash);
    if (!worktree) throw new Error('The worktree no longer exists');
    return {
      worktree,
      gitService: this.serviceOf(this.state, worktree.path),
      resolveRepoRelativePath: (rel, op) => resolveRepoRelativePath(worktree.path, rel, op),
      abbrev: ref => this.host.abbrev(ref),
      post: msg => this.host.post(msg),
    };
  }

  /** The other worktree that has `branch` checked out, as git lists it now. */
  async placeOf(branch: string): Promise<{ path: string; gitService: GitService } | null> {
    const { state } = this;
    const others = await this.othersOf(state, await this.host.gitService.worktreeList());
    const path = others.find(worktree => worktree.branch === branch)?.path;
    return path === undefined ? null : { path, gitService: this.serviceOf(state, path) };
  }

  /** A setting of git's changed: the next look makes them anew. */
  forgetServices(): void {
    this.state.services.clear();
  }

  /** The details panel shows this commit or row now. */
  onViewed(hash: string): void {
    this.state.viewed = this.state.others.some(({ path }) => worktreeRowHash(path) === hash) ? hash : null;
  }

  private rows(state: RepoState): Commit[] {
    return readShowWorktreeChanges() ? worktreeRows(state.changes) : [];
  }

  /** Without the open one. Git lists real paths, and the open folder's can go
   *  through a link. */
  private async othersOf(state: RepoState, worktrees: readonly WorktreeInfo[]): Promise<WorktreeInfo[]> {
    if (worktrees.length < 2) return [];
    const { rootPath, repoHost } = this.host.gitService;
    // A folder that can't be resolved is compared as it is.
    const here = await (state.here ??= repoHost.realPath(rootPath).catch(() => rootPath));
    return worktrees.filter(({ path, prunable, hash }) => !prunable && hash !== '' && !samePath(path, here) && !samePath(path, rootPath));
  }

  private serviceOf(state: RepoState, path: string): GitService {
    let service = state.services.get(path);
    if (!service) state.services.set(path, service = this.host.createGitService(path));
    return service;
  }

  private stopTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private get wanted(): boolean {
    return !this.disposed && this.host.panel.visible && this.inView && this.state.others.length > 0 && readShowWorktreeChanges();
  }

  private look(): void {
    this.stopTimer();
    if (!this.wanted) return;
    if (this.looking) {
      this.lookAgain = true;
      return;
    }
    runInBackground(this.read(), 'reading the changes of other worktrees');
  }

  /** Look now, or as soon as enough time has passed since the last look. */
  private lookSoon(): void {
    const wait = this.lookedAt + LOOK_MS - Date.now();
    if (wait <= 0) this.look();
    else if (this.wanted && !this.looking) this.lookIn(wait);
  }

  private lookIn(ms: number): void {
    this.stopTimer();
    this.timer = setTimeout(() => this.look(), ms);
  }

  private async read(): Promise<void> {
    this.looking = true;
    this.lookAgain = false;
    const { state } = this;
    const startedAt = this.lookedAt = Date.now();
    try {
      const found = new Map<string, { head: string; read: Omit<WorktreeChanges, 'worktree'> | null }>();
      await mapLimit(state.others, READS_AT_ONCE, async worktree => {
        if (state !== this.state) return;
        found.set(worktree.path, { head: worktree.hash, read: await this.changesIn(state, worktree) });
      });
      if (state !== this.state || this.disposed) return;
      state.changes = state.others.flatMap((worktree) => {
        const known = found.get(worktree.path);
        // It moved on since: the look that was asked for with that says more.
        if (!known || known.head !== worktree.hash) return state.changes.filter(before => before.worktree.path === worktree.path);
        return known.read ? [{ worktree, ...known.read }] : [];
      });
      this.host.graph.showWorktreeRows(this.rows(state));
      await this.updateDetails(state);
    } finally {
      this.looking = false;
      if (this.lookAgain) this.look();
      else this.schedule(Date.now() - startedAt);
    }
  }

  private async changesIn(state: RepoState, { path, branch }: WorktreeInfo): Promise<Omit<WorktreeChanges, 'worktree'> | null> {
    try {
      const service = this.serviceOf(state, path);
      const changes = await service.uncommittedChanges();
      // Only what a row will say.
      const rebase = !branch && changes.files.length > 0 ? await service.rebaseInProgress() : null;
      state.unreadable.delete(path);
      return { changes, rebase };
    } catch (err) {
      // A bare repository, or a folder on a drive that isn't there: no row.
      if (!state.unreadable.has(path)) logWarning(`reading the changes in ${path} failed`, err);
      state.unreadable.add(path);
      return null;
    }
  }

  /** The files in the details panel, also when the row says the same: a file
   *  that was changed already may have changed again. */
  private async updateDetails(state: RepoState): Promise<void> {
    const hash = state.viewed;
    const viewed = state.changes.find(({ worktree }) => worktreeRowHash(worktree.path) === hash);
    if (!viewed || hash === null) return;
    this.host.post({ type: 'commitDiffData', payload: { hash, files: viewed.changes.files } });
    try {
      const lines = await this.serviceOf(state, viewed.worktree.path).uncommittedLines();
      if (state === this.state && state.viewed === hash) this.host.post({ type: 'fileLinesData', payload: { hash, lines } });
    } catch (err) {
      // The counts shown stay; the next look reads them again.
      logWarning(`counting the changed lines in ${viewed.worktree.path} failed`, err);
    }
  }

  private schedule(tookMs: number): void {
    this.stopTimer();
    if (!this.wanted || !readAutoRefresh()) return;
    const rest = Math.min(LONGEST_REST_MS, Math.max(this.host.attention.away ? AWAY_LOOK_MS : LOOK_MS, tookMs * REST_FACTOR));
    this.lookIn(rest);
  }
}
