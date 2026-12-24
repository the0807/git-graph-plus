import { CHECKED_OUT, LOCAL_SOURCE } from '../../../../src/git/source-filter';
import { branchStore } from '../stores/branches.svelte';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import { getVsCodeApi } from '../vscode-api';

/** The sources and branches the graph is limited to, and asking for its log. */
export class GraphFilters {
  remotes = $state.raw<string[]>([]);
  branches = $state.raw<string[]>([]);

  /** Ask for the log up to `limit` commits under the current filters. Every getLog
   *  after the first carries them: the host reads a missing filter as none (#136). */
  request = (limit: number | undefined): void => {
    getVsCodeApi().postMessage({ type: 'getLog', payload: {
      limit,
      branches: this.branches.length > 0 ? this.branches : undefined,
      remoteFilter: this.remotes.length > 0 ? this.remotes : undefined,
    }});
  };

  /** Reload the graph under the current filters, keeping the loaded window size.
   *  `keepGraph` leaves the current one up meanwhile: the spinner in its place
   *  would lose the scroll position. */
  reload(keepGraph = false): void {
    if (!keepGraph || commitStore.commits.length === 0) commitStore.setLoading(true);
    this.request(commitStore.currentLimit || undefined);
  }

  /** What the toolbar's Refresh and Ctrl+R both do: reload the graph and the
   *  refs, rescan the workspace's repositories, and re-ask the LFS lock
   *  server, in case it failed earlier and has since gained lock support (#70). */
  refreshAll = (): void => {
    uiStore.operating = 'refresh';
    this.reload(true);
    const vscode = getVsCodeApi();
    vscode.postMessage({ type: 'getBranches' });
    vscode.postMessage({ type: 'getRepoList', payload: { rescan: true } });
    vscode.postMessage({ type: 'getLfsFiles', payload: { recheckLocks: true } });
  };

  setRemotes(filter: string[]): void {
    this.remotes = filter;
    if (filter.length > 0) {
      this.branches = this.branches.filter(name => {
        if (name === CHECKED_OUT) return filter.includes(LOCAL_SOURCE);
        const b = branchStore.branches.find(b => b.name === name);
        if (!b) return false;
        return b.remote ? filter.includes(b.remote) : filter.includes(LOCAL_SOURCE);
      });
    }
    this.reload();
  }

  setBranches(branches: string[]): void {
    this.branches = branches;
    this.reload();
  }
}
