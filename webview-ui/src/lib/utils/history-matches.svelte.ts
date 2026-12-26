import { requestFromHost, type HostRequest, type ResponsePayload } from './host-request';

// It can go through every commit's files; the host gives those up earlier.
const TIMEOUT_MS = 90_000;
/** Longer than the wait before the loaded commits are searched: this one runs git. */
const DELAY_MS = 350;
/** A single letter is in nearly every commit: only when asked for with Enter. */
const MIN_LENGTH = 2;

export type HistoryAnswer = Omit<ResponsePayload<'historyMatches'>, 'requestId'>;

/** Asks the host which commits of the whole history match the search, one
 *  request at a time. */
export class HistoryMatches {
  /** An answer is still to come. */
  pending = $state(false);
  /** The latest answer for the text searched for. */
  answer = $state.raw<HistoryAnswer | null>(null);
  private query = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private request: HostRequest<unknown> | null = null;
  /** The text, or the repository, has changed since the running request. */
  private stale = false;

  constructor(private readonly onAnswer: () => void) {}

  /** `now`: don't wait for the typing to pause. */
  search(query: string, now = false): void {
    if (query === this.query) {
      if (now && this.timer) this.ask();
      if (!now || this.pending || this.answer) return;
    }
    this.query = query;
    this.answer = null;
    this.schedule(now);
  }

  /** The commits have changed: look again, keeping the answer until then. */
  refresh(): void {
    if (this.query && (this.answer || this.pending)) this.schedule(false);
  }

  private schedule(now: boolean): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stale = this.request !== null;
    this.pending = now || this.query.length >= MIN_LENGTH;
    if (now) this.ask();
    else if (this.pending) this.timer = setTimeout(() => this.ask(), DELAY_MS);
  }

  private ask(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    // Asked again once it is done: git can't be stopped halfway.
    if (this.request) return;
    this.stale = false;
    const { query } = this;
    const request = requestFromHost('historyMatches', requestId => ({ type: 'searchHistory', payload: { requestId, query } }), TIMEOUT_MS);
    this.request = request;
    const done = (answer: HistoryAnswer) => {
      this.request = null;
      if (this.stale) {
        // Still waiting for the typing to pause, or not to be asked at all.
        if (this.pending && !this.timer) this.ask();
        return;
      }
      this.pending = false;
      this.answer = answer;
      this.onAnswer();
    };
    request.promise.then(done, () => done({ hashes: [], truncated: false, pathsSkipped: false, failed: true }));
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.query = '';
    this.answer = null;
    this.pending = false;
    this.stale = this.request !== null;
  }

  dispose(): void {
    this.clear();
    this.request?.cancel();
    this.request = null;
  }
}
