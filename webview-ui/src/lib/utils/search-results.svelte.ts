import { buildSearchHaystacks, carryCurrentResult, matchSearch, type SearchHaystack } from '../commit-search';
import { commitStore } from '../stores/commits.svelte';
import type { Commit } from '../types';

export interface SearchResultsOptions {
  /** `keepNavigation`: the same search ran again over reloaded commits, so
   *  the current result stays current if it still matches. */
  onResults: (matchedHashes: Set<string> | null, options?: { keepNavigation: boolean }) => void;
  onNavigate: (hash: string) => void;
}

/** The graph search: its text, the commits found and the current one. */
export class SearchResults {
  query = $state('');
  matchedHashes = $state<string[]>([]);
  currentIndex = $state(-1);
  /** The query whose results are shown; '' when none are. */
  private searchedQuery = '';
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  // One lowercased haystack per commit, so typing only scans cached strings.
  // Built on the first search over a commit list, not whenever the list
  // changes: saving a file replaces the list (its uncommitted row), and
  // rebuilding 100k strings each time nobody searches would be wasted.
  private haystackCache: { list: readonly Commit[]; haystacks: SearchHaystack[] } | null = null;

  constructor(private readonly options: SearchResultsOptions) {}

  private haystacksFor(list: readonly Commit[]) {
    if (this.haystackCache?.list !== list) this.haystackCache = { list, haystacks: buildSearchHaystacks(list) };
    return this.haystackCache.haystacks;
  }

  private doSearch(): void {
    const q = this.query.trim();
    if (!q) {
      this.clear();
      return;
    }

    const matched = matchSearch(this.haystacksFor(commitStore.commits), q);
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
    const matched = matchSearch(this.haystacksFor(list), this.searchedQuery);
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
      this.doSearch();
    } else if (backwards) {
      this.navigatePrev();
    } else if (this.matchedHashes.length > 0 && this.query.trim()) {
      this.navigateNext();
    } else {
      this.doSearch();
    }
  }

  clear = (): void => {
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
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => { this.debounceTimer = null; this.doSearch(); }, 150);
  };

  /** The search box is gone (another tab, a bisect): a pending search must not
   *  run, nor its results keep dimming the graph and hiding Load more. */
  dispose(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
    this.options.onResults(null);
  }
}
