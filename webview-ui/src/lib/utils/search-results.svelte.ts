import { buildSearchHaystacks, carryCurrentResult, matchSearch, type SearchHaystack } from '../commit-search';
import { isUncommittedRow } from '../../../../src/git/uncommitted';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { Commit } from '../types';
import { HistoryMatches } from './history-matches.svelte';

export interface SearchResultsOptions {
  /** `keepNavigation`: the same search ran again over reloaded commits, so
   *  the current result stays current if it still matches. */
  onResults: (matchedHashes: Set<string> | null, options?: { keepNavigation: boolean }) => void;
  onNavigate: (hash: string) => void;
}

/** Tells two loaded histories apart, not two states of the working tree. */
const historyKey = (history: readonly Commit[], length = history.length) => `${length}|${history[0]?.hash}|${history[length - 1]?.hash}`;
const historyOf = (list: readonly Commit[]) => list.filter(c => !isUncommittedRow(c.hash));

/** The graph search: its text, the commits found and the current one. The
 *  loaded commits are searched at once; what the host finds in the rest of the
 *  history joins them. */
export class SearchResults {
  query = $state('');
  /** Raw: only ever replaced whole, and can be most of a long history. */
  matchedHashes = $state.raw<string[]>([]);
  currentIndex = $state(-1);
  readonly history = new HistoryMatches(() => this.addHistory());
  /** Whether the search is over and found nothing. */
  readonly foundNothing = $derived(!!this.query && this.matchedHashes.length === 0 && !this.history.pending);
  /** Enter was pressed before anything was found: go to the first result. */
  private goToFirst = false;
  private listKey = '';
  private listLength = 0;
  /** The query whose results are shown; '' when none are. */
  private searchedQuery = '';
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  // One lowercased haystack per commit, so typing only scans cached strings.
  // Built on the first search over a commit list, not whenever the list
  // changes: saving a file replaces the list (its uncommitted row), and
  // rebuilding 100k strings each time nobody searches would be wasted.
  private haystackCache: { list: readonly Commit[]; haystacks: SearchHaystack[] } | null = null;

  constructor(private readonly options: SearchResultsOptions) {}

  private setList(history: readonly Commit[]): void {
    this.listKey = historyKey(history);
    this.listLength = history.length;
  }

  private haystacksFor(list: readonly Commit[]) {
    if (this.haystackCache?.list !== list) this.haystackCache = { list, haystacks: buildSearchHaystacks(list) };
    return this.haystackCache.haystacks;
  }

  /** What matches, in graph order, then what isn't loaded, newest first. */
  private matchesIn(list: readonly Commit[], query: string): string[] {
    const loaded = matchSearch(this.haystacksFor(list), query);
    const found = this.history.answer?.hashes;
    if (!found?.length) return loaded;
    // A part of the history the search itself went to: the order stays, or
    // the next step would start over.
    if (uiStore.slice && this.matchedHashes.length > 0) return [...new Set([...this.matchedHashes, ...found])];
    const matched = new Set([...loaded, ...found]);
    const inOrder = list.filter(c => matched.has(c.hash)).map(c => c.hash);
    return [...new Set([...inOrder, ...found])];
  }

  private addHistory(): void {
    this.searchAgain(commitStore.commits);
    if (this.goToFirst && this.matchedHashes.length > 0) this.navigateNext();
    this.goToFirst = false;
  }

  private doSearch(now = false): void {
    const q = this.query.trim();
    if (!q) {
      this.clear();
      return;
    }

    this.history.search(q, now);
    this.setList(historyOf(commitStore.commits));
    const matched = this.matchesIn(commitStore.commits, q);
    this.searchedQuery = q;
    this.matchedHashes = matched;
    this.currentIndex = matched.length > 0 ? 0 : -1;
    this.options.onResults(new Set(matched));

    if (matched.length > 0) {
      this.options.onNavigate(matched[0]);
    }
  }

  /** The results were for the commits loaded then. A refresh or Load more
   *  replaces them, so search again (without jumping to a result): otherwise
   *  the count went stale and newly loaded matches were never found. */
  searchAgain(list: readonly Commit[]): void {
    if (!this.searchedQuery) return;
    const history = historyOf(list);
    if (!uiStore.slice && historyKey(history) !== this.listKey) {
      // More of the same history loaded: what was found in all of it stands.
      const grown = history.length > this.listLength && historyKey(history, this.listLength) === this.listKey;
      this.setList(history);
      if (!grown) this.history.refresh();
    }
    const matched = this.matchesIn(list, this.searchedQuery);
    this.currentIndex = carryCurrentResult(this.matchedHashes, this.currentIndex, matched);
    this.matchedHashes = matched;
    this.options.onResults(new Set(matched), { keepNavigation: true });
  }

  navigatePrev = (): void => {
    if (this.matchedHashes.length === 0) return;
    // No current result (it stopped matching after a reload): start from the last.
    this.currentIndex = this.currentIndex < 0 ? this.matchedHashes.length - 1 : (this.currentIndex - 1 + this.matchedHashes.length) % this.matchedHashes.length;
    this.options.onNavigate(this.matchedHashes[this.currentIndex]);
  };

  navigateNext = (): void => {
    if (this.matchedHashes.length === 0) return;
    this.currentIndex = (this.currentIndex + 1) % this.matchedHashes.length;
    this.options.onNavigate(this.matchedHashes[this.currentIndex]);
  };

  /** Enter in the search box: the next result (the one before with Shift), or
   *  a search when the text has changed. */
  submit(backwards: boolean): void {
    if (this.debounceTimer) {
      // The results shown are still those of the text before the last edit.
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
      this.doSearch(true);
    } else if (backwards) {
      this.navigatePrev();
    } else if (this.matchedHashes.length > 0 && this.query.trim()) {
      this.navigateNext();
    } else {
      this.doSearch(true);
    }
    this.goToFirst = this.matchedHashes.length === 0 && this.history.pending;
  }

  clear = (): void => {
    this.history.clear();
    this.goToFirst = false;
    this.searchedQuery = '';
    this.query = '';
    this.matchedHashes = [];
    this.currentIndex = -1;
    this.options.onResults(null);
  };

  onInput = (): void => {
    if (!this.query.trim()) {
      this.clear();
      return;
    }
    this.goToFirst = false;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => { this.debounceTimer = null; this.doSearch(); }, 150);
  };

  /** The search box is gone (another tab, a bisect): a pending search must not
   *  run, nor its results keep dimming the graph and hiding Load more. */
  dispose(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
    this.history.dispose();
    this.options.onResults(null);
  }
}
