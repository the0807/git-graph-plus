import type { FileLines, ShownChanges, CommitGraphData, ShownRefs, PanelView, BranchInfo, HeadInfo, DiffData, Commit, CommitSignature, SignatureStatus, UserDetails, UserConfigScope, FlowInitOptions, FlowStatus, FlowBranches, GraphStyle, InteractiveRebaseMode, ConflictPrediction, MultiCommitFile, MultiCommitFileCommit, ChangedFile, LfsFile, LfsLock, CommitRange, CommitRangeEnd, CommitRangePage, ReflogEntry, ConflictSource, PausableOperation, ConflictFileStatus, ResetMode, ForceMode, RebaseTodoInput, SavedUiPrefs, RepoChangeNotice, BisectState, RepoInfo, FileCommits, HistoryMatches, BranchCleanup, CleanupBranch, TagClash, RemoteTags, TagReplacement, UndoPlan, TagRemotes, TagPush, TagPushCheck } from '../git/types';
import type { LocalChangesChoice, MergeMode, ModalDefaults } from './modal-defaults';
import type { RepoStats, StatsPeriod } from '../git/git-stats';
import type { LinkRule } from '../git/commit-link-rules';
import type { GraphColorSettings } from '../git/graph-colors';
import type { ConnectHow, ForgeErrorKind, JobAction, JobLogText, PipelineProblem, PipelineRun, PipelinesData, PlacedRequest, PullRequestsData, RerunScope, RunAttempt, RunJobs, RunsFilter } from '../pipelines/types';
import type { AvatarMode, CommitDetailsLayout, CommitDetailsTab, DateFormatSettings, TreeIndentGuides } from './setting-values';

/** LFS files at HEAD and the lock server's locks. */
export interface LfsData {
  files: LfsFile[];
  locks: LfsLock[];
}

/** What the graph does with HEAD's row after an operation. 'scroll' goes to it
 *  and tints it, when HEAD went elsewhere (a rebase, a reset, a rebase stopped
 *  at a conflict). 'tint' leaves the view where it is, when a commit was added
 *  on top or replaced there (a merge, a cherry-pick, an amend): the user may be
 *  at the next one to pick. */
export type ShowHead = 'scroll' | 'tint';

/** An operation the host reports done with `operationComplete`, which the
 *  webview matches by name (e.g. to close its modal or progress). */
export type CompletedOperation =
  | 'abort'
  | 'addRemote'
  | 'amendCommit'
  | 'bisectReset'
  | 'bisectStart'
  | 'cancelPipeline'
  | 'changeJob'
  | 'checkout'
  | 'cherryPick'
  | 'commitAmendFixup'
  | 'commitFixup'
  | 'commitSquash'
  | 'continue'
  | 'copied'
  | 'createBranch'
  | 'createTag'
  | 'deleteBranch'
  | 'deleteBranches'
  | 'deleteRemoteBranch'
  | 'deleteRemoteTag'
  | 'deleteTag'
  | 'fetch'
  | 'flowInit'
  | 'flow-start'
  | 'flow-finish'
  | 'interactiveRebase'
  | 'lfsLock'
  | 'lfsUnlock'
  | 'merge'
  | 'pull'
  | 'push'
  | 'pushAllTags'
  | 'pushTag'
  | 'rebase'
  | 'removeRemote'
  | 'removeUserDetails'
  | 'renameBranch'
  | 'rerunPipeline'
  | 'reset'
  | 'restoreStashFiles'
  | 'reverseCommitChanges'
  | 'revert'
  | 'setRemoteUrl'
  | 'setUpstream'
  | 'setUserDetails'
  | 'stashApply'
  | 'stashBranch'
  | 'stashDrop'
  | 'stashSave'
  | 'undo'
  | 'worktreeAdd'
  | 'worktreeRemove';

export type { ModalDefaults };

// Messages from Webview → Extension
export type WebviewMessage =
  | { type: 'webviewReady' }
  /** A log came that follows from one that didn't (LogReceiver). */
  | { type: 'resendLog' }
  | { type: 'getLog'; payload: { branches?: string[]; limit?: number; remoteFilter?: string[] } }
  | { type: 'getBranches' }
  | { type: 'getRepoList'; payload?: { rescan?: boolean } }
  | { type: 'checkDirty'; payload?: { requestId?: string } }
  | { type: 'getResetImpact'; payload: { ref: string; requestId: string } }
  | { type: 'predictConflicts'; payload: { ours: string; theirs: string; mode?: 'rebase'; mergeBase?: string; requestId?: string } }
  | { type: 'predictCherryPickConflicts'; payload: { commits: string[]; requestId?: string } }
  | { type: 'cancelConflictPrediction'; payload: { requestId: string } }
  | { type: 'checkout'; payload: { ref: string; pullAfter?: boolean; localChanges?: LocalChangesChoice } }
  | { type: 'getCommitDiff'; payload: { hash: string } }
  | { type: 'getFileDiff'; payload: { hash: string; file: string; oldPath?: string; staged?: boolean } }
  | { type: 'getGrammar'; payload: { requestId: string; languageId: string } }
  | { type: 'getCommitData'; payload: { hash: string } }
  | { type: 'getCommitSignature'; payload: { hash: string } }
  | { type: 'getSignatureStatuses'; payload: { hashes: string[] } }
  | { type: 'createBranch'; payload: { name: string; startPoint?: string; checkout?: boolean; publish?: boolean; publishRemote?: string; localChanges?: LocalChangesChoice } }
  | { type: 'deleteBranch'; payload: { name: string; force?: boolean; worktreePath?: string; deleteRemote?: boolean } }
  /** The local branches that are no longer needed. */
  | { type: 'getBranchCleanup'; payload: { requestId: string } }
  /** Delete them; one that moved since (another hash) stays. */
  | { type: 'deleteBranches'; payload: { branches: CleanupBranch[] } }
  | { type: 'deleteRemoteBranch'; payload: { remote: string; name: string } }
  | { type: 'renameBranch'; payload: { oldName: string; newName: string } }
  // `branch` is a full ref or a hash: a tag can have a branch's name.
  | { type: 'merge'; payload: { branch: string; noFf?: boolean; squash?: boolean; message?: string; pushAfter?: boolean; deleteSource?: boolean } }
  /** `after`: the ones that follow those already listed. */
  | { type: 'getCommitRange'; payload: { range: CommitRange; after?: CommitRangeEnd; requestId: string } }
  /** The message git would give the commit of such a merge. */
  | { type: 'getMergeMessage'; payload: { source: string; mode: Exclude<MergeMode, 'default'>; requestId: string } }
  | { type: 'fastForward'; payload: { local: string; remote: string; localChanges?: LocalChangesChoice; noCheckout?: boolean } }
  | { type: 'rebase'; payload: { onto: string; autostash?: boolean; pushAfter?: boolean } }
  /** `base: null` = rebase from the root commit (`git rebase -i --root`). */
  | { type: 'interactiveRebase'; payload: { base: string | null; todos: RebaseTodoInput[]; squashCount?: number; autostash?: boolean } }
  | { type: 'runClassicRebase'; payload: { base: string | null } }
  | { type: 'getRebaseCommits'; payload: { base: string | null; requestId: string } }
  /** What undoing the last action would do. */
  | { type: 'getUndoPlan'; payload: { requestId: string } }
  /** Undo it as shown; refused when it would now do something else. */
  | { type: 'undo'; payload: { plan: UndoPlan } }
  | { type: 'reset'; payload: { ref: string; mode: ResetMode } }
  | { type: 'push'; payload: { /** Left out: to where the branch's upstream or config says. */ remote?: string; /** Left out: the current branch. */ branch?: string; force?: ForceMode; setUpstream?: boolean; /** Push the branch only up to this commit. */ commit?: string; /** Then push all tags to this remote. */ allTagsTo?: string } }
  /** `worktreeBranch`: the branch of another worktree, fast-forwarded there; else the current one. */
  | { type: 'pull'; payload: { remote?: string; branch?: string; rebase?: boolean; stash?: boolean; worktreeBranch?: undefined } | { worktreeBranch: string } }
  | { type: 'fetch'; payload: { remote?: string; prune?: boolean; replaceTags?: TagReplacement[]; tagsChecked?: boolean } }
  | { type: 'getTagClashes'; payload: { requestId: string; remote?: string } }
  /** Whether `remotes` have the commit a tag is on, before the tag is pushed. */
  | { type: 'checkTagPush'; payload: { requestId: string; commit: string; remotes: string[] } }
  | { type: 'stashSave'; payload: { message?: string; includeUntracked?: boolean; keepIndex?: boolean } }
  | { type: 'stashApply'; payload: { hash: string; drop?: boolean } }
  | { type: 'cherryPick'; payload: { commit: string; commits?: string[]; noCommit?: boolean; pushAfter?: boolean } }
  | { type: 'revert'; payload: { commit: string; noCommit?: boolean; pushAfter?: boolean } }
  | { type: 'commitFixup'; payload: { commit: string } }
  | { type: 'commitSquash'; payload: { commit: string } }
  | { type: 'commitAmendFixup'; payload: { commit: string; message: string } }
  | { type: 'reverseCommitChanges'; payload: { commit: string; file: string; oldPath?: string; hunkIndex?: number; lineIndices?: number[] } }
  | { type: 'dragRebase'; payload: { source: string; target: string; localChanges?: LocalChangesChoice } }
  | { type: 'dragMerge'; payload: { source: string; target: string; mode: MergeMode; localChanges?: LocalChangesChoice } }
  | { type: 'addRemote'; payload: { name: string; url: string } }
  | { type: 'removeRemote'; payload: { name: string } }
  | { type: 'setRemoteUrl'; payload: { name: string; url: string } }
  | { type: 'openDiff'; payload: { file: string; oldPath?: string; staged?: boolean; target: ShownChanges } }
  | { type: 'openExternalDiff'; payload: { file: string; oldPath?: string; staged?: boolean; target: ShownChanges } }
  | { type: 'openFile'; payload: { file: string; ref?: string } }
  | { type: 'openPreview'; payload: { file: string; ref?: string } }
  /** `row`: of another worktree, by the hash of its row in the graph. */
  | { type: 'revealInExplorer'; payload: { file: string; row?: string } }
  | { type: 'copyFilePath'; payload: { file: string; row?: string } }
  | { type: 'openScmView'; payload?: { returnFocus?: boolean } }
  | { type: 'amendCommit'; payload: { message?: string; keepMessage?: boolean; resetDate?: boolean; resetAuthor?: boolean; only?: boolean; pushAfter?: boolean } }
  | { type: 'stashDrop'; payload: { hash: string } }
  | { type: 'stashBranch'; payload: { hash: string; name: string } }
  | { type: 'openStashInMultiDiff'; payload: { index: number; hash: string; message?: string } }
  | { type: 'worktreeAdd'; payload: { path: string; branch?: string; newBranch?: string } }
  | { type: 'worktreeAddModalRequest'; payload: { startPoint?: string } }
  | { type: 'worktreeRemove'; payload: { path: string; deleteBranch?: string; forceDeleteBranch?: boolean } }
  | { type: 'createTag'; payload: { name: string; ref?: string; message?: string; /** Then push the new tag. */ push?: TagPush } }
  | { type: 'deleteTag'; payload: { name: string; /** Then delete it there too. */ deleteRemote?: TagRemotes } }
  | { type: 'getReflog'; payload: { ref?: string; limit?: number; requestId: string } }
  /** `clearFilters`: rather than show a commit the filters leave out by its own
   *  history, drop the filters. */
  | { type: 'revealCommitInGraph'; payload: { hash: string; scrollOnly?: boolean; clearFilters?: boolean } }
  /** Search all history, not just the loaded commits. */
  | { type: 'searchHistory'; payload: { requestId: string; query: string } }
  /** The commits that changed a file, `from` a commit that has it. */
  | { type: 'getFileHistory'; payload: { requestId: string; path: string; from?: string } }
  | { type: 'bisectStart'; payload: { bad?: string; good?: string } }
  | { type: 'bisectGood'; payload: { ref?: string } }
  | { type: 'bisectBad'; payload: { ref?: string } }
  | { type: 'bisectSkip'; payload: { ref?: string } }
  | { type: 'bisectReset' }
  | { type: 'getStats'; payload: { requestId: string; period: StatsPeriod } }
  | { type: 'checkFlowStatus' }
  | { type: 'installGitFlow' }
  | { type: 'flowInit'; payload: FlowInitOptions }
  | { type: 'flowAction'; payload: { flowType: string; action: 'start' | 'finish'; name: string } }
  | { type: 'getFlowBranches' }
  | { type: 'getDefaultBranch' }
  | { type: 'getLfsFiles'; payload?: { recheckLocks?: boolean } }
  | { type: 'lfsLock'; payload: { file: string } }
  | { type: 'lfsUnlock'; payload: { file: string; force?: boolean } }
  | { type: 'switchRepo'; payload: { path: string } }
  | { type: 'pushTag'; payload: { name: string } & TagPush }
  | { type: 'pushAllTags'; payload: { remote?: string } }
  | { type: 'deleteRemoteTag'; payload: { name: string } & TagRemotes }
  | { type: 'copyToClipboard'; payload: { text: string } }
  | { type: 'saveCommitPatch'; payload: { hash: string; paths?: string[] } }
  | { type: 'restoreStashFiles'; payload: { hash: string; index: number; paths: string[] } }
  | { type: 'compareToWorking'; payload: { hash: string } }
  | { type: 'compareCommits'; payload: { ref1: string; ref2: string } }
  // One file's diff in compare mode; ref2 null = compare ref1 to the working tree.
  | { type: 'getCompareFileDiff'; payload: { ref1: string; ref2: string | null; file: string; oldPath?: string } }
  | { type: 'getImageAtRef'; payload: { ref: string; path: string } }
  | { type: 'continueOperation' }
  | { type: 'refreshConflicts' }
  | { type: 'stageFile'; payload: { file: string } }
  | { type: 'abortOperation' }
  | { type: 'openConflictFile'; payload: { file: string } }
  | { type: 'setUpstream'; payload: { branch: string; remote: string; remoteBranch: string; createRemote?: boolean } }
  | { type: 'openWorktreeInNewWindow'; payload: { path: string } }
  | { type: 'revealWorktree'; payload: { path: string } }
  | { type: 'showNotification'; payload: { message: string } }
  | { type: 'showTagDetails'; payload: { name: string } }
  | { type: 'getUncommittedDiff' }
  | { type: 'getMultiCommitFiles'; payload: { hashes: string[] } }
  | { type: 'getMultiCommitFileSections'; payload: { file: string; commits: MultiCommitFileCommit[] } }
  | { type: 'getAvatars'; payload: { emails: string[] } }
  | { type: 'openRemoteInBrowser'; payload: { remote: string } }
  /** Open the host's page that creates a pull request; without `remote`, `branch` is a local one. */
  | { type: 'createPullRequest'; payload: { branch: string; remote?: string } }
  | { type: 'openExternalUrl'; payload: { url: string } }
  | { type: 'openExtensionSettings' }
  | { type: 'getUserDetails'; payload: { requestId: string } }
  /** Ask the user for a folder; answered with `folderPicked`. */
  | { type: 'pickFolder'; payload: { requestId: string; defaultPath?: string } }
  | { type: 'setUserDetails'; payload: { scope: UserConfigScope; name: string; email: string } }
  | { type: 'removeUserDetails'; payload: { scope: UserConfigScope } }
  | { type: 'toggleReflogCommits'; payload: { enabled: boolean } }
  | { type: 'setSimplifyGraph'; payload: { enabled: boolean } }
  | { type: 'setMergeCollapsed'; payload: { hash: string; collapsed: boolean } }
  | { type: 'setAllMergesCollapsed'; payload: { collapsed: boolean } }
  | { type: 'revealHidden'; payload: { hash: string } }
  /** Keep these branches (full refs) in the graph's leftmost lanes, in this order. */
  | { type: 'setPinnedBranches'; payload: { branches: string[] } }
  | { type: 'setUiPref'; payload: Partial<SavedUiPrefs> }
  /** Look for new pipelines now: of another remote, older ones too (`more`), or
   *  also those of an older commit (`hash`). */
  | { type: 'getPipelines'; payload: { remote?: string; more?: boolean; hash?: string } }
  /** Look for pipelines among all the remote has; `more` goes further back
   *  with the same filter. */
  | { type: 'findPipelines'; payload: { requestId: string; remote: string; filter: RunsFilter; more: boolean } }
  /** The pipelines of commits on screen that the list doesn't go back to. */
  | { type: 'getCommitPipelines'; payload: { remote: string; hashes: string[] } }
  /** The pull requests of branches on screen that no open one on the list is of. */
  | { type: 'getBranchRequests'; payload: { branches: { remote: string; branch: string }[] } }
  /** Whether the Pipelines tab is the one shown. */
  /** The view the page shows now; the graph until it says so. */
  | { type: 'setView'; payload: { view: PanelView } }
  | { type: 'getPipelineJobs'; payload: { requestId: string; remote: string; runId: string; attempt?: number; waitForGraph?: boolean } }
  /** How a run went before its attempt `latest`. */
  | { type: 'getRunAttempts'; payload: { requestId: string; remote: string; runId: string; latest: number } }
  | { type: 'getJobLog'; payload: { requestId: string; remote: string; jobId: string } }
  | { type: 'rerunPipeline'; payload: { remote: string; runId: string; scope: RerunScope } }
  | { type: 'cancelPipeline'; payload: { remote: string; runId: string } }
  | { type: 'changeJob'; payload: { remote: string; runId: string; jobId: string; action: JobAction } }
  | { type: 'connectPipelines'; payload: { how: ConnectHow } };

// Messages from Extension → Webview
export type ExtensionMessage =
  | { type: 'logData'; payload: CommitGraphData }
  /** The "Uncommitted changes" row's new count, when the row stays on screen:
   *  the graph is unchanged, so only that row is sent, not the whole log. */
  | { type: 'uncommittedRow'; payload: { row: Commit } }
  /** The same log, with other rows for the changes of other worktrees. */
  | { type: 'worktreeRows'; payload: { logData: CommitGraphData } }
  | { type: 'branchData'; payload: ShownRefs }
  | { type: 'fullRefresh'; payload: { logData: CommitGraphData; branchData: ShownRefs; showHead?: ShowHead } }
  /** A checkout moved HEAD in the loaded graph: shown at once, ahead of the
   *  `fullRefresh` that follows. */
  | { type: 'headMoved'; payload: { logData: CommitGraphData; branches: BranchInfo[]; head: HeadInfo } }
  | { type: 'commitDiffData'; payload: { hash?: string; files: ChangedFile[] } }
  /** Comes after the files they are of; '' and those of a comparison or selection. */
  | { type: 'fileLinesData'; payload: { hash: string; lines: FileLines[] } }
  | { type: 'fileDiffData'; payload: { hash: string; file: string; staged?: boolean; diff: DiffData | null; failed?: boolean; compare?: { ref1: string; ref2: string | null } } }
  | { type: 'commitSignatureData'; payload: { hash: string; signature: CommitSignature } }
  | { type: 'signatureStatuses'; payload: { statuses: Record<string, SignatureStatus>; requested: string[] } }
  | { type: 'rebaseCommitsData'; payload: { requestId: string; commits: Commit[]; failed?: boolean } }
  | { type: 'reflogData'; payload: { requestId: string; entries: ReflogEntry[]; hasMore: boolean; failed?: boolean } }
  | { type: 'historyMatches'; payload: HistoryMatches & { requestId: string; failed?: boolean } }
  | { type: 'fileHistoryData'; payload: FileCommits & { requestId: string; failed?: boolean } }
  | { type: 'repoChanged'; payload: { what: RepoChangeNotice } }
  | { type: 'error'; payload: { message: string; /** The request that failed. */ source?: WebviewMessage['type'] } }
  | { type: 'notGitRepo' }
  | { type: 'operationComplete'; payload: { operation: CompletedOperation } }
  | { type: 'operationPaused'; payload: { operation: PausableOperation } }
  | { type: 'dirtyState'; payload: { dirty: boolean; requestId?: string } }
  | { type: 'undoPlanData'; payload: { requestId: string; plan: UndoPlan | null } }
  | { type: 'resetImpact'; payload: { requestId: string; lost: number; isAncestor: boolean } }
  /** Which tags are on which remote, as far as known. */
  | { type: 'remoteTags'; payload: { remotes: RemoteTags[] } }
  /** Null when a remote couldn't be read. */
  | { type: 'tagClashes'; payload: { requestId: string; clashes: TagClash[] | null } }
  | { type: 'tagPushCheck'; payload: { requestId: string } & TagPushCheck }
  | { type: 'branchCleanupData'; payload: { requestId: string; cleanup: BranchCleanup | null } }
  | { type: 'commitRangeData'; payload: { requestId: string; failed?: boolean } & CommitRangePage }
  | { type: 'mergeMessageData'; payload: { requestId: string; message: string } }
  | { type: 'conflictPrediction'; payload: ConflictPrediction & { requestId?: string } }
  /** The repository's bisect state (null = none in progress), sent with every branch refresh. */
  | { type: 'bisectState'; payload: { state: BisectState | null } }
  | { type: 'statsData'; payload: { requestId: string; stats: RepoStats | null } }
  /** `path` is null when the dialog was cancelled. */
  | { type: 'folderPicked'; payload: { requestId: string; path: string | null } }
  | { type: 'lfsData'; payload: LfsData }
  | { type: 'tagDetailsData'; payload: { name: string; hash: string; message?: string; isAnnotated: boolean } }
  | { type: 'setLocale'; payload: { locale: string; homeDir?: string } }
  | { type: 'setInteractiveRebaseMode'; payload: { mode: InteractiveRebaseMode } }
  | { type: 'setDefaults'; payload: ModalDefaults }
  | { type: 'setGraphStyle'; payload: { style: GraphStyle } }
  | { type: 'setAutoLoadHistory'; payload: { enabled: boolean } }
  | { type: 'setCommitDetailsDefaultTab'; payload: { tab: CommitDetailsTab } }
  | { type: 'setCommitDetailsLayout'; payload: { layout: CommitDetailsLayout } }
  | { type: 'setShowReflogCommits'; payload: { enabled: boolean } }
  | { type: 'setShowSignatureStatus'; payload: { enabled: boolean } }
  | { type: 'setAnimations'; payload: { enabled: boolean } }
  | { type: 'setRenderMarkdownInGraph'; payload: { enabled: boolean } }
  | { type: 'setShowCommitBody'; payload: { enabled: boolean } }
  | { type: 'setDoubleClickCheckout'; payload: { commitRow: boolean; refBadge: boolean } }
  | { type: 'setAvatarMode'; payload: { mode: AvatarMode } }
  | { type: 'setDateFormat'; payload: DateFormatSettings }
  /** VS Code's `editor.tabSize`, for the diff view. */
  | { type: 'setTabSize'; payload: { size: number } }
  | { type: 'setGraphColors'; payload: GraphColorSettings }
  | { type: 'setCommitLinkRules'; payload: { rules: LinkRule[] } }
  | { type: 'repoList'; payload: { repos: RepoInfo[]; active: string } }
  | { type: 'uncommittedDiffData'; payload: { staged: ChangedFile[]; unstaged: ChangedFile[] } }
  | { type: 'multiCommitFilesData'; payload: { files: MultiCommitFile[] } }
  | { type: 'multiCommitFileSectionsData'; payload: { file: string; commits: MultiCommitFileCommit[]; sections: Array<{ commit: string; diff: DiffData }>; failed?: boolean } }
  | { type: 'imageData'; payload: { ref: string; path: string; base64: string; mimeType: string } }
  | { type: 'avatarData'; payload: { email: string; mode: AvatarMode; dataUri: string | null } }
  | { type: 'conflictData'; payload: { operation: ConflictSource; files: ConflictFileStatus[] } }
  | { type: 'setTreeSettings'; payload: { indent: number; renderIndentGuides: TreeIndentGuides } }
  | { type: 'setFileIconTheme'; payload: { theme: import('./theme-types').FileIconTheme | null; kind: import('./theme-types').ColorThemeKind } }
  | { type: 'setSyntaxTheme'; payload: { theme: import('./theme-types').SyntaxTheme | null; languages: import('./theme-types').LanguageMaps } }
  | { type: 'grammarData'; payload: { requestId: string; languageId: string; registrations: import('./grammars').GrammarRegistration[] | null } }
  | { type: 'revealCommit'; payload: { hash: string; detailsTab?: CommitDetailsTab; fullscreen?: boolean } }
  /** Show the diff of a file the details panel lists, over the whole view. */
  /** `file` by its key in the list (fileKey in git/uncommitted.ts). */
  | { type: 'showFileDiff'; payload: { file: string } }
  | { type: 'setHostFeatures'; payload: { pickFolder: boolean; previewExtensions: string[] } }
  | { type: 'setUiPrefs'; payload: SavedUiPrefs }
  | { type: 'flowStatus'; payload: FlowStatus }
  | { type: 'flowBranches'; payload: FlowBranches }
  | { type: 'defaultBranch'; payload: { name: string | null } }
  | { type: 'userDetailsData'; payload: { requestId: string; details: UserDetails | null } }
  | { type: 'commitData'; payload: { commit: Commit } }
  | { type: 'pipelinesData'; payload: PipelinesData }
  /** All found so far; none when that `failed`. */
  | { type: 'foundPipelines'; payload: { requestId: string; runs: PipelineRun[]; hasMore: boolean; failed?: PipelineProblem } }
  /** Answers `getCommitPipelines`; `runs` is null when they couldn't be read. */
  | { type: 'commitPipelines'; payload: { remote: string; hashes: string[]; runs: PipelineRun[] | null } }
  /** The host has just looked again, whether or not the list changed: the
   *  jobs and log of a run that is going on may have. */
  | { type: 'pipelinesPolled' }
  | { type: 'pipelineJobs'; payload: RunJobs & { requestId: string; failed?: ForgeErrorKind } }
  | { type: 'runAttempts'; payload: { requestId: string; attempts: RunAttempt[]; failed?: ForgeErrorKind } }
  | { type: 'jobLog'; payload: { requestId: string; log: JobLogText | null; failed?: ForgeErrorKind } }
  | { type: 'setShowPipelineStatus'; payload: { enabled: boolean } }
  | { type: 'pullRequestsData'; payload: PullRequestsData }
  /** Answers `getBranchRequests`; `requests` is null when they couldn't be read. */
  | { type: 'branchRequests'; payload: { branches: { remote: string; branch: string }[]; requests: PlacedRequest[] | null } }
  | { type: 'setShowPullRequests'; payload: { enabled: boolean } }
  | { type: 'showModal'; payload: ShowModalPayload };

/** The stash a modal is about. Actions go by `hash`: `index` moves when
 *  another stash is made or dropped, and only names it to the user. */
export interface StashTarget { hash: string; index: number; message: string }

/** A sidebar/command request to open one of the webview's modals. */
export type ShowModalPayload =
  | { modal: 'deleteBranch'; branchName: string }
  | { modal: 'deleteTag'; tagName: string }
  | ({ modal: 'stashDrop' } & StashTarget)
  | ({ modal: 'stashBranch' } & StashTarget)
  | ({ modal: 'stashPop' } & StashTarget)
  | { modal: 'renameBranch'; branchName: string }
  | { modal: 'setUpstream'; branchName: string; upstream?: string }
  | { modal: 'mergeBranch'; ref: string }
  /** The current branch onto `ref`. */
  | { modal: 'rebaseBranch'; ref: string }
  | { modal: 'createBranch' }
  | { modal: 'cleanUpBranches' }
  | { modal: 'createTag' }
  | { modal: 'stashSave' }
  | { modal: 'checkoutRemote'; remoteName: string; localName: string }
  | { modal: 'deleteRemoteTag'; tagName: string }
  | { modal: 'pushTag'; tagName: string }
  | { modal: 'pushAllTags' }
  | { modal: 'tagDetails'; tagName: string }
  | { modal: 'removeWorktree'; path: string; branch: string }
  | { modal: 'deleteRemoteBranch'; remote: string; name: string }
  | { modal: 'addWorktree'; defaultPath: string; startPoint?: string }
  | { modal: 'manageRemotes' }
  | { modal: 'fetch' }
  /** `branch`: one of a worktree; empty for a worktree without one. */
  | { modal: 'pull'; branch?: string }
  /** `branch`: a local branch other than the current one. */
  | { modal: 'push'; branch?: string };
