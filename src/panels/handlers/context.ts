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
  | 'conflicts'
  | 'fetchOnlineAvatar'
  | 'gitService'
  | 'graph'
  | 'makeBranchColorResolver'
  | 'logs'
  | 'maybeWriteCommitGraph'
  | 'onPushed'
  | 'panel'
  | 'pipelines'
  | 'post'
  | 'postGrammar'
  | 'postInitialSettings'
  | 'postLfsData'
  | 'remoteTags'
  | 'repoToken'
  | 'postOperationComplete'
  | 'postShowModal'
  | 'predictions'
  | 'pullRequests'
  | 'processPendingModal'
  | 'processPendingReveal'
  | 'refreshAll'
  | 'repoPath'
  | 'repos'
  | 'resolveRepoRelativePath'
  | 'saveUiPrefs'
  | 'sequences'
  | 'switchRepo'
  | 'worktreeChanges'
>;

export type MessageOf<T extends WebviewMessage['type']> = Extract<WebviewMessage, { type: T }>;

/** Handlers for webview messages, keyed by message type. */
export type MessageHandlers = {
  [T in WebviewMessage['type']]?: (ctx: PanelContext, message: MessageOf<T>) => Promise<void> | void;
};
