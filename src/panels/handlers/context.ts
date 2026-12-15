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
  | 'buildLogPayload'
  | 'cachedRepos'
  | 'collapsedMerges'
  | 'commitFilesSequence'
  | 'currentBranchFilter'
  | 'currentLimit'
  | 'currentRemoteFilter'
  | 'fetchBranchData'
  | 'fetchOnlineAvatar'
  | 'fileDiffSequence'
  | 'gitService'
  | 'isFirstGetLog'
  | 'logSequence'
  | 'makeBranchColorResolver'
  | 'maybeWriteCommitGraph'
  | 'multiCommitSectionsSequence'
  | 'openCompareDiffInEditor'
  | 'openDiffInEditor'
  | 'openFileInEditor'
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
  | 'reflogSequence'
  | 'refreshAll'
  | 'repoPath'
  | 'resolveRepoRelativePath'
  | 'restoreGraphState'
  | 'saveUiPrefs'
  | 'savedFilters'
  | 'searchSequence'
  | 'sendRepoList'
  | 'setAsideLocalChanges'
  | 'simplifyGraph'
  | 'statsSequence'
  | 'swapRepo'
  | 'unhide'
>;

export type MessageOf<T extends WebviewMessage['type']> = Extract<WebviewMessage, { type: T }>;

/** Handlers for webview messages, keyed by message type. */
export type MessageHandlers = {
  [T in WebviewMessage['type']]?: (ctx: PanelContext, message: MessageOf<T>) => Promise<void> | void;
};
