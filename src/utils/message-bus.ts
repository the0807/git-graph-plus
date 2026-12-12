import type { CommitGraphData, BranchData, DiffData, Commit, WorktreeInfo, CommitSignature, SignatureStatus, UserDetails, UserConfigScope } from '../git/types';

export interface LinkRule {
  pattern: string;
  url: string;
}

export interface ModalDefaults {
  push: { force: 'none' | 'with-lease' | 'force'; setUpstream: boolean; allTags: boolean };
  pull: { rebase: boolean; stash: boolean };
  fetch: { allRemotes: boolean };
  merge: { mode: 'default' | 'no-ff' | 'squash'; pushAfter: boolean; deleteSource: boolean };
  rebase: { autostash: boolean; pushAfter: boolean };
  amend: { keepMessage: boolean; resetDate: boolean; resetAuthor: boolean; only: boolean; pushAfter: boolean };
  checkout: { dirty: 'keep' | 'stash' | 'discard' };
  checkoutRemote: { dirty: 'keep' | 'stash' | 'discard' };
  createBranch: { checkout: boolean; publish: boolean };
  createTag: { push: boolean };
  cherryPick: { noCommit: boolean; pushAfter: boolean };
  revert: { noCommit: boolean; pushAfter: boolean };
  reset: { mode: 'soft' | 'mixed' | 'hard' };
  stashSave: { includeUntracked: boolean; keepIndex: boolean };
  deleteBranch: { force: boolean; deleteRemote: boolean };
  deleteTag: { deleteRemote: boolean };
  removeWorktree: { deleteBranch: boolean };
}

// Messages from Webview → Extension
export type WebviewMessage =
  | { type: 'webviewReady' }
  | { type: 'getLog'; payload: { branch?: string; branches?: string[]; limit?: number; skip?: number; remoteFilter?: string[] } }
  | { type: 'getBranches' }
  | { type: 'getRepoList' }
  | { type: 'checkDirty'; payload?: { requestId?: string } }
  | { type: 'getResetImpact'; payload: { ref: string; requestId: string } }
  | { type: 'predictConflicts'; payload: { ours: string; theirs: string; mode?: 'rebase'; mergeBase?: string; requestId?: string } }
  | { type: 'predictCherryPickConflicts'; payload: { commits: string[]; requestId?: string } }
  | { type: 'checkout'; payload: { ref: string; pullAfter?: boolean; force?: boolean; merge?: boolean; stash?: boolean; stashUntracked?: boolean; clean?: boolean } }
  | { type: 'getCommitDiff'; payload: { hash: string } }
  | { type: 'getFileDiff'; payload: { hash: string; file: string } }
  | { type: 'getGrammar'; payload: { requestId: number; languageId: string } }
  | { type: 'getCommitData'; payload: { hash: string } }
  | { type: 'getCommitSignature'; payload: { hash: string } }
  | { type: 'getSignatureStatuses'; payload: { hashes: string[] } }
  | { type: 'createBranch'; payload: { name: string; startPoint?: string; checkout?: boolean; publish?: boolean; stash?: boolean; stashUntracked?: boolean; force?: boolean; clean?: boolean; merge?: boolean } }
  | { type: 'deleteBranch'; payload: { name: string; force?: boolean; worktreePath?: string; deleteRemote?: boolean } }
  | { type: 'deleteRemoteBranch'; payload: { remote: string; name: string } }
  | { type: 'renameBranch'; payload: { oldName: string; newName: string } }
  | { type: 'merge'; payload: { branch: string; noFf?: boolean; ffOnly?: boolean; squash?: boolean; pushAfter?: boolean; deleteSource?: boolean } }
  | { type: 'fastForward'; payload: { local: string; remote: string; stash?: boolean; stashUntracked?: boolean; clean?: boolean; noCheckout?: boolean } }
  | { type: 'abortMerge' }
  | { type: 'rebase'; payload: { onto: string; autostash?: boolean; pushAfter?: boolean } }
  | { type: 'abortRebase' }
  | { type: 'continueRebase' }
  | { type: 'skipRebase' }
  /** `base: null` = rebase from the root commit (`git rebase -i --root`). */
  | { type: 'interactiveRebase'; payload: { base: string | null; todos: Array<{ action: string; hash: string; subject: string; message?: string }>; squashCount?: number; autostash?: boolean } }
  | { type: 'runClassicRebase'; payload: { base: string | null } }
  | { type: 'getRebaseCommits'; payload: { base: string | null } }
  | { type: 'reset'; payload: { ref: string; mode: 'soft' | 'mixed' | 'hard' } }
  | { type: 'push'; payload: { remote?: string; branch?: string; force?: 'with-lease' | 'force'; setUpstream?: boolean; /** Push only up to this commit of the current branch. */ commit?: string } }
  | { type: 'pull'; payload: { remote?: string; branch?: string; rebase?: boolean; stash?: boolean } }
  | { type: 'fetch'; payload: { remote?: string; prune?: boolean } }
  | { type: 'stashSave'; payload: { message?: string; includeUntracked?: boolean; keepIndex?: boolean } }
  | { type: 'stashApply'; payload: { index: number; drop?: boolean } }
  | { type: 'cherryPick'; payload: { commit: string; commits?: string[]; noCommit?: boolean; pushAfter?: boolean } }
  | { type: 'revert'; payload: { commit: string; noCommit?: boolean; pushAfter?: boolean } }
  | { type: 'commitFixup'; payload: { commit: string } }
  | { type: 'commitSquash'; payload: { commit: string } }
  | { type: 'commitAmendFixup'; payload: { commit: string; message: string } }
  | { type: 'reverseCommitChanges'; payload: { commit: string; file: string; hunkIndex?: number; lineIndices?: number[] } }
  | { type: 'dragRebase'; payload: { source: string; target: string; force?: boolean; merge?: boolean; stash?: boolean; stashUntracked?: boolean; clean?: boolean } }
  | { type: 'dragMerge'; payload: { source: string; target: string; force?: boolean; merge?: boolean; stash?: boolean; stashUntracked?: boolean; clean?: boolean } }
  | { type: 'addRemote'; payload: { name: string; url: string } }
  | { type: 'removeRemote'; payload: { name: string } }
  | { type: 'setRemoteUrl'; payload: { name: string; url: string } }
  | { type: 'openDiff'; payload: { file: string; commitHash?: string; ref1?: string; ref2?: string; staged?: boolean } }
  | { type: 'openExternalDiff'; payload: { hash: string; file: string } }
  | { type: 'openFile'; payload: { file: string; ref?: string } }
  | { type: 'revealInExplorer'; payload: { file: string } }
  | { type: 'copyFilePath'; payload: { file: string } }
  | { type: 'openScmView'; payload?: { returnFocus?: boolean } }
  | { type: 'amendCommit'; payload: { message?: string; keepMessage?: boolean; resetDate?: boolean; resetAuthor?: boolean; only?: boolean; pushAfter?: boolean } }
  | { type: 'stashDrop'; payload: { index: number } }
  | { type: 'stashRename'; payload: { index: number; message: string } }
  | { type: 'openStashInMultiDiff'; payload: { index: number; hash: string; message?: string } }
  | { type: 'worktreeAdd'; payload: { path: string; branch?: string; newBranch?: string } }
  | { type: 'worktreeAddModalRequest'; payload: { startPoint?: string } }
  | { type: 'worktreeRemove'; payload: { path: string; deleteBranch?: string } }
  | { type: 'createTag'; payload: { name: string; ref?: string; message?: string } }
  | { type: 'deleteTag'; payload: { name: string } }
  | { type: 'searchCommits'; payload: { query: string; author?: string; after?: string; before?: string } }
  | { type: 'searchByHash'; payload: { hash: string } }
  | { type: 'searchByFile'; payload: { file: string } }
  | { type: 'getActivityLog' }
  | { type: 'getReflog'; payload?: { ref?: string; limit?: number } }
  | { type: 'revealCommitInGraph'; payload: { hash: string } }
  | { type: 'bisectStart'; payload: { bad?: string; good?: string } }
  | { type: 'bisectGood'; payload: { ref?: string } }
  | { type: 'bisectBad'; payload: { ref?: string } }
  | { type: 'bisectSkip' }
  | { type: 'bisectReset' }
  | { type: 'getStats' }
  | { type: 'lsTree'; payload: { ref: string; path?: string } }
  | { type: 'checkFlowStatus' }
  | { type: 'flowInit'; payload: { productionBranch: string; developBranch: string; featurePrefix: string; releasePrefix: string; hotfixPrefix: string; versionTagPrefix: string } }
  | { type: 'flowAction'; payload: { flowType: string; action: string; name: string } }
  | { type: 'getFlowBranches' }
  | { type: 'getDefaultBranch' }
  | { type: 'getSubmodules' }
  | { type: 'submoduleUpdate' }
  | { type: 'getLfsFiles'; payload?: { recheckLocks?: boolean } }
  | { type: 'lfsLock'; payload: { file: string } }
  | { type: 'lfsUnlock'; payload: { file: string; force?: boolean } }
  | { type: 'switchRepo'; payload: { path: string } }
  | { type: 'getWorktrees' }
  | { type: 'pruneWorktrees' }
  | { type: 'pushTag'; payload: { name: string; remote?: string } }
  | { type: 'pushAllTags'; payload: { remote?: string } }
  | { type: 'deleteRemoteTag'; payload: { name: string; remote?: string } }
  | { type: 'copyToClipboard'; payload: { text: string } }
  | { type: 'saveCommitPatch'; payload: { hash: string; paths?: string[] } }
  | { type: 'restoreStashFiles'; payload: { index: number; paths: string[] } }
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
  | { type: 'showNotification'; payload: { message: string } }
  | { type: 'showTagDetails'; payload: { name: string } }
  | { type: 'getUncommittedDiff' }
  | { type: 'getUncommittedFileDiff'; payload: { file: string; staged: boolean } }
  | { type: 'getMultiCommitSections'; payload: { hashes: string[] } }
  | { type: 'getAvatar'; payload: { email: string } }
  | { type: 'openRemoteInBrowser'; payload: { remote: string } }
  | { type: 'openExternalUrl'; payload: { url: string } }
  | { type: 'openExtensionSettings' }
  | { type: 'getUserDetails' }
  | { type: 'setUserDetails'; payload: { scope: UserConfigScope; name: string; email: string } }
  | { type: 'removeUserDetails'; payload: { scope: UserConfigScope } }
  | { type: 'toggleReflogCommits'; payload: { enabled: boolean } }
  | { type: 'setSimplifyGraph'; payload: { enabled: boolean } }
  | { type: 'setMergeCollapsed'; payload: { hash: string; collapsed: boolean } }
  | { type: 'setAllMergesCollapsed'; payload: { collapsed: boolean } }
  | { type: 'revealHidden'; payload: { hash: string } }
  | { type: 'setUiPref'; payload: { diffMode?: 'inline' | 'side-by-side'; fileViewMode?: 'tree' | 'list'; fileSortKey?: 'path' | 'name' | 'status' } };

// Messages from Extension → Webview
export type ExtensionMessage =
  | { type: 'logData'; payload: CommitGraphData }
  | { type: 'branchData'; payload: BranchData }
  | { type: 'fullRefresh'; payload: { logData: CommitGraphData; branchData: BranchData } }
  | { type: 'commitDiffData'; payload: { hash?: string; diffs?: DiffData[]; files: Array<{ path: string; status: string; oldPath?: string }> } }
  | { type: 'fileDiffData'; payload: { hash: string; file: string; key?: string; diff: DiffData | null; compare?: { ref1: string; ref2: string | null } } }
  | { type: 'commitSignatureData'; payload: { hash: string; signature: CommitSignature } }
  | { type: 'signatureStatuses'; payload: { statuses: Record<string, SignatureStatus> } }
  | { type: 'rebaseCommitsData'; payload: { base: string | null; commits: Commit[] } }
  | { type: 'searchResults'; payload: CommitGraphData }
  | { type: 'activityLogData'; payload: Array<{ command: string; timestamp: string; success: boolean; duration: number }> }
  | { type: 'reflogData'; payload: { entries: Array<{ hash: string; shortHash: string; selector: string; message: string; date: string; dangling: boolean }>; hasMore: boolean } }
  | { type: 'repoChanged'; payload: { what: string } }
  | { type: 'error'; payload: { message: string; command?: string; source?: string } }
  | { type: 'notGitRepo' }
  | { type: 'operationComplete'; payload: { operation: string; success: boolean } }
  | { type: 'operationPaused'; payload: { operation: 'rebase' } }
  | { type: 'checkoutBlocked'; payload: { ref: string; pullAfter?: boolean } }
  | { type: 'dirtyState'; payload: { dirty: boolean; requestId?: string } }
  | { type: 'resetImpact'; payload: { requestId: string; lost: number; isAncestor: boolean } }
  | { type: 'conflictPrediction'; payload: { hasConflict: boolean; files: string[]; truncated?: boolean; requestId?: string } }
  | { type: 'bisectResult'; payload: { message: string } }
  /** The repository's bisect state (null = none in progress), sent with every branch refresh. */
  | { type: 'bisectState'; payload: { message: string | null } }
  | { type: 'statsData'; payload: { byAuthor: Array<{ author: string; email: string; count: number }>; byWeekdayHour: Array<{ weekday: number; hour: number; count: number }> } }
  | { type: 'lsTreeData'; payload: { ref: string; path?: string; entries: Array<{ mode: string; type: 'blob' | 'tree'; hash: string; name: string }> } }
  | { type: 'submoduleData'; payload: Array<{ hash: string; path: string; status: string }> }
  | { type: 'lfsData'; payload: { files: Array<{ oid: string; path: string }>; locks: Array<{ path: string; owner: string; id: string }> } }
  | { type: 'tagDetailsData'; payload: { name: string; hash: string; message?: string; isAnnotated: boolean } }
  | { type: 'setLocale'; payload: { locale: string; homeDir?: string } }
  | { type: 'setInteractiveRebaseMode'; payload: { mode: 'ui' | 'classic' } }
  | { type: 'setDefaults'; payload: ModalDefaults }
  | { type: 'setLoadMoreCount'; payload: { count: number } }
  | { type: 'setGraphStyle'; payload: { style: 'rounded' | 'angular' } }
  | { type: 'setAutoLoadHistory'; payload: { enabled: boolean } }
  | { type: 'setCommitDetailsDefaultTab'; payload: { tab: 'commit' | 'changes' } }
  | { type: 'setShowReflogCommits'; payload: { enabled: boolean } }
  | { type: 'setShowSignatureStatus'; payload: { enabled: boolean } }
  | { type: 'setRenderMarkdownInGraph'; payload: { enabled: boolean } }
  | { type: 'setDoubleClickCheckout'; payload: { commitRow: boolean; refBadge: boolean } }
  | { type: 'setAvatarMode'; payload: { mode: 'online' | 'local' | 'off' } }
  | { type: 'setDateFormat'; payload: { type: 'absolute' | 'relative'; format: 'default' | 'custom'; pattern: string; locale: string } }
  | { type: 'setBadgeBarThickness'; payload: { width: number } }
  | { type: 'setGraphColors'; payload: { colors: string[] } }
  | { type: 'setCommitLinkRules'; payload: { rules: LinkRule[] } }
  | { type: 'repoList'; payload: { repos: Array<{ path: string; name: string; type: 'root' | 'submodule' | 'nested' }>; active: string } }
  | { type: 'worktreeData'; payload: WorktreeInfo[] }
  | { type: 'uncommittedDiffData'; payload: { staged: Array<{ path: string; status: string }>; unstaged: Array<{ path: string; status: string }> } }
  | { type: 'multiCommitSectionsData'; payload: { files: Array<{ path: string; status: string }>; sections: Array<{ file: string; commit: string; diff: DiffData }> } }
  | { type: 'imageData'; payload: { ref: string; path: string; base64: string; mimeType: string } }
  | { type: 'avatarData'; payload: { email: string; mode: 'online' | 'local' | 'off'; dataUri: string | null } }
  | { type: 'conflictData'; payload: { operation: string; files: Array<{ path: string; resolved: boolean }> } }
  | { type: 'setTreeSettings'; payload: { indent: number; renderIndentGuides: 'none' | 'onHover' | 'always' } }
  | { type: 'setFileIconTheme'; payload: { theme: import('./icon-theme').FileIconTheme | null; kind: 'light' | 'dark' | 'highContrast' | 'highContrastLight' } }
  | { type: 'setSyntaxTheme'; payload: { theme: import('./color-theme').SyntaxTheme | null; languages: import('./icon-theme').LanguageMaps } }
  | { type: 'grammarData'; payload: { requestId: number; languageId: string; registrations: import('./grammars').GrammarRegistration[] | null } }
  | { type: 'revealCommit'; payload: { hash: string; detailsTab?: 'commit' | 'changes' } }
  | { type: 'setUiPrefs'; payload: { diffMode: 'inline' | 'side-by-side'; fileViewMode: 'tree' | 'list'; fileSortKey: 'path' | 'name' | 'status' } }
  | { type: 'flowStatus'; payload: { installed: boolean; initialized: boolean; config: { productionBranch: string; developBranch: string; featurePrefix: string; releasePrefix: string; hotfixPrefix: string; versionTagPrefix: string } | null } }
  | { type: 'flowBranches'; payload: { features: string[]; releases: string[]; hotfixes: string[] } }
  | { type: 'defaultBranch'; payload: { name: string | null } }
  | { type: 'userDetailsData'; payload: UserDetails }
  | { type: 'showModal'; payload:
    | { modal: 'deleteBranch'; branchName: string }
    | { modal: 'deleteTag'; tagName: string }
    | { modal: 'stashDrop'; index: number; message: string }
    | { modal: 'stashPop'; index: number; message: string }
    | { modal: 'renameBranch'; branchName: string }
    | { modal: 'mergeBranch'; branchName: string }
    | { modal: 'createBranch' }
    | { modal: 'createTag' }
    | { modal: 'stashSave' }
    | { modal: 'checkoutRemote'; remoteName: string; localName: string }
    | { modal: 'deleteRemoteTag'; tagName: string }
    | { modal: 'removeWorktree'; path: string; branch: string }
    | { modal: 'deleteRemoteBranch'; remote: string; name: string }
    | { modal: 'addWorktree'; defaultPath: string; startPoint?: string }
    | { modal: 'manageRemotes' }
  };
