import { LogReceiver } from '../../../../src/utils/log-transfer';
import { applyLog, showHeadAfterOperation } from '../apply-log';
import { conflictOpLabel } from '../conflict-op-label';
import { endsConflict } from '../ends-conflict';
import { openHostModal } from '../host-modal';
import { t } from '../i18n/index.svelte';
import { showInGraph, showSlice } from '../show-in-graph';
import { applyStoreMessage } from '../store-messages';
import { branchStore } from '../stores/branches.svelte';
import { checkoutProgress } from '../stores/checkout-progress.svelte';
import { commitStore } from '../stores/commits.svelte';
import { fileHistoryStore } from '../stores/file-history.svelte';
import { modalStore } from '../stores/modals.svelte';
import { signatureStore } from '../stores/signatures.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { BisectState } from '../types';
import { getVsCodeApi, type SentMessage } from '../vscode-api';
import { GraphFill } from './graph-fill';
import type { GraphFilters } from './graph-filters.svelte';
import type { OperationStatus } from './operation-status.svelte';

/** Applies the host's messages to the app: the stores take theirs first. */
export class AppMessages {
  bisect = $state.raw<BisectState | null>(null);
  // A sidebar stash click before the first load, replayed once the graph is there.
  private pendingReveal: string | null = null;
  private readonly fill: GraphFill;
  private readonly logs = new LogReceiver();
  private askedForLog = false;

  constructor(
    private readonly filters: GraphFilters,
    private readonly operation: OperationStatus,
    private readonly jumpToHead: () => void,
  ) {
    this.fill = new GraphFill(filters.request);
  }

  private settleReveal(): void {
    const hash = this.pendingReveal;
    this.pendingReveal = null;
    if (hash) showInGraph(hash);
  }

  receive(sent: SentMessage): void {
    checkoutProgress.receive(sent);
    const msg = this.logs.unpack(sent);
    if (!msg) {
      // Those on their way follow from the lost one too: ask once.
      if (!this.askedForLog) getVsCodeApi().postMessage({ type: 'resendLog' });
      this.askedForLog = true;
      return;
    }
    if (msg !== sent) this.askedForLog = false;
    if (applyStoreMessage(msg)) return;
    switch (msg.type) {
      case 'logData':
        if (msg.payload.remoteFilter !== undefined) this.filters.remotes = msg.payload.remoteFilter;
        if (msg.payload.branches !== undefined) this.filters.branches = msg.payload.branches;
        this.fill.receive(msg.payload, (filled) => {
          applyLog(msg.payload, { filled });
          if (msg.payload.slice) showSlice(msg.payload.slice);
          else {
            // A normal payload ends the view of a slice.
            uiStore.slice = null;
            this.settleReveal();
            if (msg.payload.reveal) showInGraph(msg.payload.reveal.hash, msg.payload.reveal.scrollOnly);
          }
        });
        break;
      case 'branchData':
        branchStore.setData(msg.payload);
        break;
      case 'worktreeRows':
        // The log that is on its way has them too, and so has the graph once a slice is left.
        if (uiStore.slice || commitStore.loading || commitStore.loadingMore) break;
        applyLog(msg.payload.logData);
        break;
      case 'headMoved':
        // Another log is on its way or on screen: the refresh that follows shows it.
        if (uiStore.slice || commitStore.loading || commitStore.loadingMore) break;
        branchStore.moveHead(msg.payload.branches, msg.payload.head);
        applyLog(msg.payload.logData);
        break;
      case 'fullRefresh':
        this.fill.drop();
        this.filters.remotes = msg.payload.logData.remoteFilter ?? [];
        this.filters.branches = msg.payload.logData.branches ?? [];
        {
          const upstreams = branchStore.upstreams;
          branchStore.setData(msg.payload.branchData);
          const selectionDropped = applyLog(msg.payload.logData, { linked: branchStore.upstreams !== upstreams });
          // A full refresh carries the normal graph, so end the view of a
          // slice: its banner would outlive it.
          uiStore.slice = null;
          if (msg.payload.showHead) showHeadAfterOperation(msg.payload.showHead, selectionDropped, this.jumpToHead);
          this.settleReveal();
          fileHistoryStore.refresh();
        }
        break;
      case 'repoList':
        // Signature cache is per repo; drop it when the active repo changes.
        if (msg.payload.active !== uiStore.activeRepo) signatureStore.clear();
        // A switch from another repo (not the first list, which can arrive
        // after the mount's conflict check): the conflict or pause belongs to
        // the repo left behind, and the host reports the new repo's own.
        if (uiStore.activeRepo && msg.payload.active !== uiStore.activeRepo) {
          this.operation.clear();
          this.fill.drop();
          // So does an open modal: confirming it would act on the new repo.
          modalStore.closeAll();
          checkoutProgress.clear();
          fileHistoryStore.close();
        }
        uiStore.repos = msg.payload.repos;
        uiStore.activeRepo = msg.payload.active;
        commitStore.notGitRepo = false;
        break;
      case 'tagDetailsData':
        modalStore.openTagDetails(msg.payload.name, msg.payload.message);
        break;
      case 'conflictData':
        this.operation.conflict = msg.payload;
        this.operation.pending = null;
        break;
      case 'notGitRepo':
        this.fill.drop();
        commitStore.notGitRepo = true;
        commitStore.setLoading(false);
        break;
      case 'error':
        uiStore.setError(msg.payload.message);
        // Only a failed log read ends the graph's loading (or Load more's);
        // a fetch or stats failure meanwhile leaves it running.
        if (msg.payload.source === 'getLog') {
          this.fill.fail();
          commitStore.failLoading();
        }
        if (msg.payload.source === 'continueOperation' || msg.payload.source === 'abortOperation') this.operation.pending = null;
        // Close only the modal that originated the failing operation. An
        // unrelated background failure (e.g. a getStats refresh) used to
        // close any in-progress modal — including one the user was
        // composing form data into — which silently destroyed their input.
        modalStore.closeForSource(msg.payload.source);
        break;
      case 'bisectState':
        this.bisect = msg.payload.state;
        break;
      case 'operationPaused':
        this.operation.paused = msg.payload.operation;
        // Continuing out of a conflict can stop at the next edit step:
        // the conflict is resolved, so swap to the pause banner.
        this.operation.conflict = null;
        this.operation.pending = null;
        break;
      case 'operationComplete':
        if (msg.payload.operation === 'bisectReset') {
          this.bisect = null;
        }
        if (msg.payload.operation === 'copied') {
          getVsCodeApi().postMessage({ type: 'showNotification', payload: { message: t('copiedToClipboard') } });
        }
        if (msg.payload.operation === 'continue' && this.operation.pending?.kind === 'continue') {
          getVsCodeApi().postMessage({ type: 'showNotification', payload: { message: t('conflict.resolveSuccess', { operation: conflictOpLabel(this.operation.pending.operation) }) } });
        }
        // Only the continue/abort itself (or what ends the conflict) settles
        // a pending one; a copied hash or a fetch meanwhile must not.
        if (endsConflict(msg.payload.operation)) {
          this.operation.clear();
        }
        break;
      case 'showModal':
        openHostModal(msg.payload);
        break;
      case 'revealCommit':
        if (msg.payload.detailsTab) uiStore.detailsTabRequest = { hash: msg.payload.hash, tab: msg.payload.detailsTab };
        if (commitStore.commits.length === 0) {
          this.pendingReveal = msg.payload.hash;
        } else {
          showInGraph(msg.payload.hash);
        }
        if (msg.payload.fullscreen) uiStore.showFileDiff(null);
        else uiStore.endFileDiff();
        break;
    }
  }
}
