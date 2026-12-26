import { showInGraph } from '../show-in-graph';
import { requestFromHost, type HostRequest, type ResponsePayload } from '../utils/host-request';
import { uiStore } from './ui.svelte';

/** Following a file through a large repository's history takes a while. */
const TIMEOUT_MS = 120_000;

type FileCommits = ResponsePayload<'fileHistoryData'>;

/** The file whose history the graph marks: the commits that changed it stand
 *  out, and are stepped through. */
class FileHistoryStore {
  /** The file asked for; null when no history is shown. */
  path = $state<string | null>(null);
  /** Null until the host has answered. */
  commits = $state.raw<FileCommits | null>(null);
  readonly matched = $derived(this.commits ? new Set(this.commits.hashes) : null);
  /** The selected commit's place in the history, -1 when it isn't in it. */
  readonly index = $derived(this.commits && uiStore.selectedCommitHash ? this.commits.hashes.indexOf(uiStore.selectedCommitHash) : -1);
  /** The last commit of the history that was selected, to step on from. */
  private last = -1;
  private from: string | undefined;
  private request: HostRequest<FileCommits> | null = null;

  /** `from`: a commit that has the file under this name. */
  open(path: string, from?: string): void {
    this.close();
    this.path = path;
    this.from = from;
    this.ask(() => {
      // Opened from one of its commits, it starts there.
      if (this.index < 0) this.goTo(0);
      else this.last = this.index;
    });
  }

  /** The repository has changed: look again, keeping what is shown until then. */
  refresh(): void {
    if (this.path !== null) this.ask();
  }

  private ask(then?: () => void): void {
    const { path, from } = this;
    if (path === null) return;
    // The first answer is still to come, and is what the history starts with.
    if (!then && !this.commits) return;
    this.request?.cancel();
    this.request = requestFromHost('fileHistoryData', requestId => ({ type: 'getFileHistory', payload: { requestId, path, from } }), TIMEOUT_MS);
    this.request.promise.then(answer => {
      this.request = null;
      // The host has said why. What is shown stays.
      if (answer.failed) { if (!this.commits) this.close(); return; }
      this.commits = answer;
      then?.();
    }, () => { if (!this.commits) this.close(); });
  }

  private target(by: 1 | -1): number {
    if (this.index >= 0) return this.index + by;
    // Another commit was selected meanwhile: back to where the stepping was.
    return Math.max(this.last, 0);
  }

  canStep(by: 1 | -1): boolean {
    const at = this.target(by);
    return at >= 0 && at < (this.commits?.hashes.length ?? 0);
  }

  /** To the next older (1) or newer (-1) commit of the history. */
  step(by: 1 | -1): void {
    if (this.canStep(by)) this.goTo(this.target(by));
  }

  private goTo(at: number): void {
    const hash = this.commits?.hashes[at];
    if (!hash) return;
    this.last = at;
    showInGraph(hash);
  }

  close = (): void => {
    this.request?.cancel();
    this.request = null;
    this.path = null;
    this.commits = null;
    this.last = -1;
  };
}

export const fileHistoryStore = new FileHistoryStore();
