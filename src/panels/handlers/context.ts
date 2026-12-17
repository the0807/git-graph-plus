import type { WebviewMessage } from '../../utils/message-bus';
import type { MainPanel } from '../MainPanel';

/**
 * The part of the panel a message handler may use. Kept to an explicit list
 * so the handlers' reach into MainPanel stays visible and reviewable.
 */
export type PanelContext = Pick<MainPanel,
  | 'abbrev'
  | 'allConflictFiles'
  | 'assertSafeArgPath'
  | 'cachedRepos'
  | 'cancelConflictPrediction'
  | 'collapsedMerges'
  | 'currentBranchFilter'
  | 'currentLimit'
  | 'currentRemoteFilter'
  | 'fetchBranchData'
  | 'fetchOnlineAvatar'
  | 'gitService'
  | 'isFirstGetLog'
  | 'makeBranchColorResolver'
  | 'maybeWriteCommitGraph'
  | 'panel'
  | 'post'
  | 'postConflictPrediction'
  | 'postFilteredLog'
  | 'postGrammar'
  | 'postInitialSettings'
  | 'postLfsData'
  | 'postOperationComplete'
  | 'postShowModal'
  | 'processPendingModal'
  | 'processPendingReveal'
  | 'rawLog'
  | 'readBisectState'
  | 'readLog'
  | 'refreshAll'
  | 'repoPath'
  | 'resolveBranchFilter'
  | 'resolveRepoRelativePath'
  | 'restoreGraphState'
  | 'saveUiPrefs'
  | 'logFilters'
  | 'sequences'
  | 'sendRepoList'
  | 'simplifyGraph'
  | 'swapRepo'
  | 'unhide'
  | 'windowedLogPayload'
>;

export type MessageOf<T extends WebviewMessage['type']> = Extract<WebviewMessage, { type: T }>;

/** Handlers for webview messages, keyed by message type. */
export type MessageHandlers = {
  [T in WebviewMessage['type']]?: (ctx: PanelContext, message: MessageOf<T>) => Promise<void> | void;
};
