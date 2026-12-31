import type { WebviewMessage } from '../../src/utils/message-bus';

/**
 * Messages that only ask for something to show, or change how it is shown.
 * After a lost connection they are sent again. Any other message is an action
 * (a push, a delete): by then the graph, and what the user meant, can have
 * changed, so it is never sent later or twice. A new message counts as an
 * action until it is listed here.
 */
const VIEW_MESSAGES: ReadonlySet<string> = new Set<WebviewMessage['type']>([
  'webviewReady', 'resendLog', 'getLog', 'getBranches', 'getRepoList', 'checkDirty', 'getResetImpact',
  'predictConflicts', 'predictCherryPickConflicts', 'cancelConflictPrediction',
  'getCommitDiff', 'getFileDiff', 'getGrammar', 'getCommitData', 'getCommitSignature', 'getSignatureStatuses',
  'getBranchCleanup', 'getTagClashes', 'checkTagPush', 'getUndoPlan', 'getCommitRange', 'getMergeMessage', 'getRebaseCommits', 'getReflog', 'revealCommitInGraph', 'searchHistory', 'getFileHistory',
  'getStats', 'checkFlowStatus', 'getFlowBranches', 'getDefaultBranch', 'getLfsFiles', 'switchRepo',
  'compareToWorking', 'compareCommits', 'getCompareFileDiff', 'getImageAtRef', 'refreshConflicts',
  'getUncommittedDiff', 'getMultiCommitFiles', 'getMultiCommitFileSections', 'getAvatars', 'getUserDetails',
  'toggleReflogCommits', 'setSimplifyGraph', 'setMergeCollapsed', 'setAllMergesCollapsed', 'revealHidden', 'setPinnedBranches', 'setUiPref',
  'getPipelines', 'findPipelines', 'getCommitPipelines', 'getBranchRequests', 'setPipelinesInView', 'getPipelineJobs', 'getRunAttempts', 'getJobLog',
]);

export const isViewMessage = (type: string): boolean => VIEW_MESSAGES.has(type);
