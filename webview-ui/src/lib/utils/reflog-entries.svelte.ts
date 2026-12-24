import type { ReflogEntry } from '../types';
import { requestFromHost, type HostRequest } from './host-request';

const REFLOG_TIMEOUT_MS = 30_000;
const PAGE = 200;

/** The reflog of a ref, read page by page. */
export class ReflogEntries {
  /** The ref whose reflog is shown; '' until the first load. */
  ref = $state('');
  // Raw: replaced whole, never edited in place, and it can be thousands long.
  entries = $state.raw<ReflogEntry[]>([]);
  loading = $state(true);
  hasMore = $state(false);
  loadingMore = $state(false);
  /** The reflog couldn't be read (git failed or the host didn't answer). */
  loadFailed = $state(false);
  moreFailed = $state(false);
  private limit = PAGE;
  private request: HostRequest<unknown> | null = null;

  /** Read it again, as far as it is shown. */
  load(): void {
    if (!this.ref) this.ref = 'HEAD';
    if (this.entries.length === 0) this.loading = true;
    this.ask(this.limit);
  }

  /** Show another ref's from its first page. */
  open(ref: string): void {
    this.ref = ref;
    this.entries = [];
    this.hasMore = false;
    this.loading = true;
    this.loadingMore = false;
    this.ask();
  }

  loadMore = (): void => {
    this.loadingMore = true;
    this.ask(this.limit + PAGE);
  };

  cancel(): void {
    this.request?.cancel();
  }

  // Ask for `limit` entries of the ref. Only the latest request's answer is
  // applied: a newer ref or page cancels the older one.
  private ask(limit = PAGE): void {
    this.limit = limit;
    this.request?.cancel();
    this.loadFailed = false;
    this.moreFailed = false;
    const req = requestFromHost('reflogData', requestId => ({ type: 'getReflog', payload: { ref: this.ref, limit, requestId } }), REFLOG_TIMEOUT_MS);
    this.request = req;
    // A failed "load more" keeps the entries already shown.
    const fail = () => {
      if (this.loadingMore) {
        this.moreFailed = true;
        this.limit = this.entries.length; // back to the pages shown
      } else {
        this.loadFailed = true;
      }
      this.loading = false;
      this.loadingMore = false;
    };
    req.promise.then(result => {
      if (result.failed) { fail(); return; }
      this.loading = false;
      this.loadingMore = false;
      this.entries = result.entries;
      this.hasMore = result.hasMore;
    }, fail);
  }
}
