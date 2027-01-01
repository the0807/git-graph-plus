import type { FileStatus } from './file-status';
import type { GraphDots } from './graph-dots';
import type { GraphPaths } from './graph-paths';

/** A multi-step git command that stopped part way, usually at a conflict. */
export type OperationType = 'merge' | 'rebase' | 'am' | 'cherry-pick' | 'revert' | 'squash';

/** What left files in conflict: an operation, or local changes put back onto
 *  other content (a stash apply, an autostash, `checkout --merge`). git keeps
 *  no state for the latter, so it can be neither continued nor aborted: it is
 *  over once every file is staged. */
export type ConflictSource = OperationType | 'local-changes';

/** An operation that can wait without a conflict: a rebase at an `edit` step,
 *  a cherry-pick or revert with commits left to apply. */
export type PausableOperation = Extract<OperationType, 'rebase' | 'cherry-pick' | 'revert'>;

/** The operation in progress, if any. */
export interface OperationState {
  type: OperationType | null;
  /** A cherry-pick or revert of several commits whose stopped one was already
   *  committed (in Source Control, a terminal): the rest is still to be applied. */
  betweenCommits?: true;
}

/**
 * Where a bisect stands, read from the repository: waiting for both a good
 * and a bad commit, testing `current` with roughly `steps` steps left
 * after it, or finished with its first bad commit.
 */
export type BisectState =
  | { phase: 'waiting' }
  | { phase: 'testing'; current: string; steps: number }
  | { phase: 'found'; culprit: string; subject: string };

/**
 * What changed in a repository, as the file watcher tells it: refs (HEAD,
 * branches, tags, config), status (the index or the working tree), operation
 * (a merge or rebase starting or ending), or something it couldn't place.
 */
export type RepoChange = 'refs' | 'status' | 'operation' | 'unknown';

/** What the panel tells its webview changed: a repo change, or a switch to another repo. */
export type RepoChangeNotice = RepoChange | 'repo';

/** A file a commit, a comparison or the working tree changed: its git
 *  status letter (`A`, `M`, `D`, `R`, ...) and, for a rename or copy, the
 *  path it had before. */
export interface ChangedFile {
  path: string;
  status: FileStatus;
  oldPath?: string;
  /** Set only on uncommitted changes. */
  staged?: boolean;
}

/** How many lines a changed file gained and lost. A binary file has none. */
export interface FileLines {
  path: string;
  /** Set only on uncommitted changes. */
  staged?: boolean;
  added: number;
  deleted: number;
}

/** One changed file of a multi-commit selection, with the selected commits
 *  that changed it (newest first) and the path it had in each of them. */
export interface MultiCommitFile extends ChangedFile {
  commits: MultiCommitFileCommit[];
}

/** A file Git LFS tracks, by its object id. */
export interface LfsFile { oid: string; path: string }

/** A Git LFS lock on the lock server. */
export interface LfsLock { path: string; owner: string; id: string }

/** One conflicted file of the conflict UI, and whether it is resolved now. */
export interface ConflictFileStatus { path: string; resolved: boolean }

export interface Commit {
  hash: string;
  abbreviatedHash: string;
  author: PersonInfo;
  committer: PersonInfo;
  subject: string;
  body: string;
  parents: string[];
  refs: Ref[];
  /** Set only when the log pulled in reflog commits (`includeReflog`): no
   *  branch, remote branch, tag, HEAD or stash reaches this commit. */
  unreachable?: boolean;
  /** Set only on a row of uncommitted changes (`isUncommittedRow`): how many
   *  files have staged and unstaged (untracked included) changes, and for
   *  those of another worktree, which one. */
  uncommitted?: ChangeCounts & { worktree?: WorktreeRow };
}

/** The numbers of uncommitted changes (see changeCounts). */
export interface ChangeCounts {
  staged: number;
  unstaged: number;
  /** The files, one with both kinds of changes once. */
  total: number;
  modified: number;
  added: number;
  deleted: number;
}

/** The other worktree a row of uncommitted changes is about. */
export interface WorktreeRow {
  path: string;
  isMain: boolean;
  /** The commit it has checked out. */
  head: string;
  /** Its branch, also while that is being rebased, or its folder without one. */
  name: string;
  /** Why it has no branch checked out; absent with one. */
  state?: 'rebase' | 'detached';
}

/** A rebase that waits to be finished. */
export interface RebaseInProgress {
  /** The branch it moves at its end; null for one of a detached HEAD. */
  branch: string | null;
}

/** What a worktree has that isn't committed. */
export interface UncommittedChanges {
  staged: number;
  unstaged: number;
  /** Each says whether it is staged; one with both kinds of changes is here twice. */
  files: ChangedFile[];
}

/** What git's `%G?` codes come down to (mapSignatureStatus). */
export type SignatureStatus = 'good' | 'none' | 'unverified' | 'bad';

/** On-demand signature details for a single commit (Details panel). */
export interface CommitSignature {
  status: SignatureStatus;
  signer?: string;
  keyId?: string;
}

export interface PersonInfo {
  name: string;
  email: string;
  date: string;
}

/** A ref on a commit. Only a remote branch has a remote: `remote` is always
 *  set there and never elsewhere, so `remote-branch` narrows it to a string. */
export type Ref =
  | { type: 'branch' | 'tag' | 'head' | 'stash'; name: string; remote?: undefined }
  | { type: 'remote-branch'; name: string; remote: string };

export type RemoteBranchRef = Extract<Ref, { type: 'remote-branch' }>;

/** One identity scope's `user.name` / `user.email` (either may be unset). */
export interface UserIdentity {
  name: string | null;
  email: string | null;
}

/** The author/committer identity git uses, per config scope. `effective` is
 *  what git actually resolves for this repo (local > global > system, plus any
 *  `include`/`includeIf`), so it can differ from both explicit scopes. */
export interface UserDetails {
  local: UserIdentity;
  global: UserIdentity;
  effective: UserIdentity;
}

export type UserConfigScope = 'local' | 'global';

export interface GraphPathData {
  /** x and y of each point in turn, down the graph. */
  points: number[];
  color: number;
  colorOverride?: string;
  /** Reflog-only segment (#64): drawn as a gray line. */
  unreachable?: boolean;
}

export interface GraphLinkData {
  start: { x: number; y: number };
  control: { x: number; y: number };
  end: { x: number; y: number };
  color: number;
  colorOverride?: string;
  /** Leaves a reflog-only commit (#64). */
  unreachable?: boolean;
}

/** Fold state of a merge that can be collapsed in the graph. */
export type FoldState = 'collapsed' | 'expanded';

export interface GraphDotData {
  center: { x: number; y: number };
  color: number;
  colorOverride?: string;
  type: 'default' | 'head' | 'merge';
  /** Set on merges that can be folded. */
  fold?: FoldState;
  /** Reflog-only commit (#64): drawn as a dashed hollow gray node. */
  unreachable?: boolean;
  /** A branch pinned to the left points here. */
  pinned?: boolean;
  /** Uncommitted changes: a dashed hollow gray node. */
  uncommitted?: boolean;
}

/** Which commits a search found, newest first. */
export interface HistoryMatches {
  hashes: string[];
  /** There are more than were asked for. */
  truncated: boolean;
}

/** The commits that changed a file, newest first. */
export interface FileCommits {
  hashes: string[];
  /** The file's path in each commit: a rename changes it. */
  paths: Record<string, string>;
  truncated: boolean;
}

/** What the graph shows in place of the loaded history: that of one commit
 *  outside of it ("Show in Graph"). */
export interface GraphSlice { hash: string }

export interface CommitGraphData {
  commits: Commit[];
  paths?: GraphPaths;
  links?: GraphLinkData[];
  dots?: GraphDots;
  commitLeftMargin?: number[];
  hasMore?: boolean;
  currentLimit?: number;
  remoteFilter?: string[];
  branches?: string[];
  /** Set while the graph shows a part of the history instead of its loaded
   *  window. Absent on normal log payloads, which ends that view. */
  slice?: GraphSlice;
  /** Loaded up to this commit, to be shown now; `scrollOnly` leaves the selection as it is. */
  reveal?: { hash: string; scrollOnly?: boolean };
  /** The branches kept in the leftmost lanes, in that order, as full refs. */
  pinnedBranches?: string[];
  /** Simplify (#95) is on for this payload. */
  simplifyGraph?: boolean;
  /** Collapsed merge hash -> number of commits hidden under it. */
  collapsedCount?: Record<string, number>;
  /** Kept commit hash -> number of Simplify-hidden commits beneath it. */
  simplifiedCount?: Record<string, number>;
  /** Loaded commits hidden by Simplify or a collapsed merge. */
  hiddenHashes?: string[];
  /** Visible commit -> parents rewired across hidden commits (graph topology
   *  only; `commits` keep their real parents). Only rewired commits appear. */
  graphParents?: Record<string, string[]>;
  /** A re-render of the loaded log after a view toggle, not a reply to a
   *  getLog/refresh: leaves the webview's loading flags alone. */
  viewOnly?: boolean;
}

interface BranchBase {
  name: string;
  hash: string;
  /** A remote's default branch, as its `<remote>/HEAD` says, or the local
   *  branch of that name. */
  isDefault?: boolean;
}

export interface LocalBranch extends BranchBase {
  remote?: undefined;
  current: boolean;
  upstream?: string;
  /** The upstream is a branch of this repository (`branch.<name>.remote = .`),
   *  so its name holds no remote, also when it has a `/`. */
  upstreamIsLocal?: boolean;
  /** True when the branch still has upstream config but the tracked remote
   *  branch no longer exists (git reports the track field as "gone"). */
  upstreamGone?: boolean;
  /** The remote git pushes it to: `branch.<name>.pushRemote`,
   *  `remote.pushDefault`, else its upstream's. Unset when none is configured
   *  or it is a bare URL. */
  pushRemote?: string;
  /** Only for an upstream of another name: the remote branch a plain `git push`
   *  goes to by `push.default`. Unset when git refuses that push, as it does
   *  by default. */
  pushTarget?: string;
  ahead: number;
  behind: number;
}

/** Its name starts with that of its remote: `origin/main`. */
export interface RemoteBranch extends BranchBase {
  /** '' for a ref right under `refs/remotes/`, as git-svn makes them. */
  remote: string;
}

/** Told apart with isLocalBranch() and isRemoteBranch() (branch-kind.ts). */
export type BranchInfo = LocalBranch | RemoteBranch;

/** What can be undone with GitUndo. */
export type UndoableAction = 'commit' | 'amend' | 'merge' | 'cherry-pick' | 'revert' | 'pull' | 'rebase' | 'reset' | 'checkout';

/** What undoing the last action would do. `message` is its reflog entry's. */
export type UndoPlan =
  /** Move the branch (null: a detached HEAD) back. `pushedTo`: the upstream
   *  ref that has what is undone. */
  | { kind: 'reset'; action: Exclude<UndoableAction, 'checkout'>; message: string; mode: 'soft' | 'mixed' | 'keep'; branch: string | null; from: string; to: string; pushedTo: string | null }
  /** Check out the branch, or the commit (`detached`), left before. */
  | { kind: 'checkout'; message: string; from: string; to: string; detached: boolean }
  | { kind: 'none'; reason: 'empty' | 'busy' }
  | { kind: 'none'; reason: 'unsupported'; message: string };

/** A local branch offered for deletion, with the commit it was listed at. */
export interface CleanupBranch { name: string; hash: string }

/** The same as listed, with its last commit. */
export interface CleanupCandidate extends CleanupBranch { subject: string; author: string; authorEmail: string; authorDate: string; committerDate: string }

/** The local branches that are no longer needed. */
export interface BranchCleanup {
  /** The default branch, which `merged` is judged against; null when there is none. */
  base: string | null;
  /** `atBase`: on the commit `base` or its upstream is on, as a branch just
   *  created is before its first commit. */
  merged: Array<CleanupCandidate & { atBase: boolean }>;
  /** Their upstream is gone. `unmerged`: commits that only this branch has. */
  gone: Array<CleanupCandidate & { unmerged: number }>;
}

/** The commit a tag is on. */
export type TagCommit = Omit<CleanupCandidate, 'name'>;

/** What a tag is on: `oid` is the ref's own value, a tag object's for an
 *  annotated one. Without a commit it couldn't be read, or it isn't one. */
interface TagSide { oid: string; commit: TagCommit | null }

/** A local tag that one or more remotes have on another object. */
export interface TagClash { name: string; local: TagSide; remotes: Array<TagSide & { remote: string }> }

/** The local tags that a remote has on the same object. */
export interface RemoteTags { remote: string; tags: string[] }

/** A tag to move, and the objects it is on and goes to. */
export interface TagReplacement { name: string; from: string; to: string }

export interface RemoteInfo {
  name: string;
  fetchUrl: string;
  pushUrl: string;
  /** The address in the config, where it is another one than `fetchUrl`:
   *  `url.<base>.insteadOf` rewrites it. */
  configuredUrl?: string;
  /** Its host calls a pull request a merge request (GitLab). */
  mergeRequests?: boolean;
}

export interface TagInfo {
  name: string;
  hash: string;
  message?: string;
  isAnnotated: boolean;
}

export interface StashEntry {
  index: number;
  message: string;
  date: string;
  /** What its actions name it by: the index moves. */
  hash: string;
  parentHash?: string;
}

/** One `git reflog` entry, for the Reflog view. */
export interface ReflogEntry {
  hash: string;
  shortHash: string;
  selector: string;
  message: string;
  date: string;
  /** Reachable from no ref: only the reflog keeps it. */
  dangling: boolean;
}

export interface DiffData {
  file: string;
  oldFile?: string;
  newFile?: string;
  content?: DiffFileContent;
  hunks: DiffHunk[];
  isBinary: boolean;
  isImage: boolean;
}

export interface DiffFileContent {
  oldText: string;
  newText: string;
  oldPath: string;
  newPath: string;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface DiffLine {
  type: 'context' | 'add' | 'delete';
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
  /** The file's last line, not ended by a newline (git's `\ No newline at end of file`). */
  noNewline?: true;
}

export interface HeadInfo {
  /** True when HEAD is not on a branch (detached, or mid-rebase / bisect). */
  detached: boolean;
  /** Full commit hash HEAD points at; empty when HEAD is unborn. */
  hash: string;
}

export interface BranchData {
  head: HeadInfo;
  branches: BranchInfo[];
  tags: TagInfo[];
  remotes: RemoteInfo[];
  /** `checkout.defaultRemote`, when set: taken before `origin` where no remote is named. */
  preferredRemote?: string | null;
  stashes: StashEntry[];
  worktrees: WorktreeInfo[];
}

/** The refs as the webview gets them. It asks for a tag's details when it shows
 *  them, and a repository can have tens of thousands. */
export type ShownRefs = Omit<BranchData, 'tags'> & {
  /** The names of the tags. */
  tags: string[];
};

export interface WorktreeInfo {
  path: string;
  hash: string;
  branch: string;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
  isMain: boolean;
}

export interface LogOptions {
  /** Graph branch filter: these branch names are passed instead of the glob arguments. */
  branches?: string[];
  limit?: number;
  sortOrder?: 'author-date' | 'date' | 'topological';
  remoteFilter?: string[]; // undefined = all; [LOCAL_SOURCE] = local only; ['origin'] = origin only; etc.
  /** When true (and the log is unfiltered), also walk from every commit in
   *  the HEAD and local-branch reflogs, so otherwise-unreachable commits
   *  (e.g. pre-rebase copies) appear in the graph, flagged `unreachable`. */
  includeReflog?: boolean;
}

/** What `git reset` keeps: the index and working tree (soft), the working tree (mixed), nothing (hard). */
export type ResetMode = 'soft' | 'mixed' | 'hard';

/** A force push, with or without a lease on the remote branch. */
export type ForceMode = 'with-lease' | 'force';

/** The actions of an interactive rebase todo line the editor offers. */
export const REBASE_ACTIONS = ['pick', 'squash', 'fixup', 'reword', 'edit', 'drop'] as const;
export type RebaseAction = typeof REBASE_ACTIONS[number];

/** One entry of the interactive rebase editor's list. */
export interface RebaseTodoInput {
  action: RebaseAction;
  hash: string;
  subject: string;
  /** The message the user typed, for a reword or a squash group's target. */
  message?: string;
}

/** How the diff view lays out a change. */
export type DiffMode = 'inline' | 'side-by-side';
/** How the details panel lists changed files. */
export type FileViewMode = 'tree' | 'list';
/** What the details panel sorts changed files by. */
export type FileSortKey = 'path' | 'name' | 'status';

/** The diff and file-list view preferences, kept across sessions. */
export interface SavedUiPrefs {
  diffMode: DiffMode;
  fileViewMode: FileViewMode;
  fileSortKey: FileSortKey;
  /** In pixels. */
  pipelineListWidth: number;
  /** How much of a run's view the log below its jobs takes; null for what the
   *  jobs leave. */
  pipelineLogRatio: number | null;
  /** Wrap the lines of a job's log. */
  wrapLogLines: boolean;
  /** The list of pipelines is folded away beside a run. */
  pipelineListFolded: boolean;
  /** Leave the runs of pull and merge requests out of the list of pipelines. */
  hidePipelineRequests: boolean;
  /** A graph wider than its view moves sideways with a scroll, to keep the messages in view. */
  followMessages: boolean;
  /** The lines each file gained and lost, in the lists of changed files. */
  showFileLines: boolean;
  graphColumns: GraphColumnWidths;
}

/** The widths the user gave the columns of the graph, in pixels; null for one
 *  that fits what is in it. */
export interface GraphColumnWidths {
  author: number | null;
  hash: number | null;
  date: number | null;
}

/** Line style used when drawing the commit graph (`gitGraphPlus.graphStyle`). */
export type GraphStyle = 'rounded' | 'angular';

/** How interactive rebase runs (`gitGraphPlus.interactiveRebaseMode`). */
export type InteractiveRebaseMode = 'ui' | 'classic';

/** The flow types whose prefix is asked for when setting a workflow up. */
export type FlowInitType = 'feature' | 'bugfix' | 'release' | 'hotfix' | 'support';

/** A long-lived branch of the workflow. */
export interface FlowBase {
  name: string;
  /** The branch its work moves on to, or null for the last one (production). */
  parent: string | null;
  /** Whether a finish into the parent is merged back into this branch. */
  autoUpdate: boolean;
}

/** How branches of one flow type are made and finished. */
export interface FlowTopic {
  prefix: string;
  startPoint: string;
  /** The branch a finish merges into. */
  parent: string;
  /** What a finish puts before the name in its tag, or null when it doesn't tag. */
  tagPrefix: string | null;
  /** False for branches meant to stay (support), which are never merged back. */
  finishes: boolean;
}

/** The repository's workflow. Its branch types are by name: the usual ones
 *  (feature, hotfix, ...) and any it defines itself. */
export interface FlowConfig {
  bases: FlowBase[];
  topics: Partial<Record<string, FlowTopic>>;
}

/** A workflow git-flow-next has a preset for, by that preset's name. */
export type FlowWorkflow = 'classic' | 'github' | 'gitlab';

export type FlowBranchRole = 'production' | 'develop' | 'staging' | 'main';

/** What to set up, with a name for each branch and type the workflow has. */
export interface FlowInitOptions {
  workflow: FlowWorkflow;
  branches: Partial<Record<FlowBranchRole, string>>;
  prefixes: Partial<Record<FlowInitType, string>>;
  versionTagPrefix: string;
  /** The remote git-flow is to use; absent when the repository has none. */
  remote?: string;
}

/** The `git flow` command found: git-flow-next, an older edition the extension
 *  can't use, or none. */
export type FlowCli = 'next' | 'other' | 'missing';

/** Whether git-flow can be used here, and its config once initialized. */
export interface FlowStatus {
  cli: FlowCli;
  initialized: boolean;
  config: FlowConfig | null;
  /** The remote git-flow is set to use, when its config names one. */
  remote?: string;
}

/** The local branches of each flow type. */
export type FlowBranches = Partial<Record<string, string[]>>;

/** Whether an operation (merge, rebase, cherry-pick, revert) would conflict. */
export interface ConflictPrediction {
  hasConflict: boolean;
  files: string[];
  /** git could not tell (an error, a timeout, a git too old for merge-tree
   *  --write-tree): `hasConflict` is then false but means nothing. */
  unknown?: boolean;
}

/** A selected commit that changed a file of a multi-commit selection, and the
 *  path the file had there when that commit renamed it. */
export interface MultiCommitFileCommit {
  commit: string;
  oldPath?: string;
}

/** A set of commits an operation would move, for a modal to list:
 *  - `between`: `from..to` (what a merge of `to` brings in with from=HEAD,
 *    what a push sends to an existing remote branch, what a reset drops);
 *  - `notOnRemote`: commits of `to` no ref of `remote` has (a push that
 *    creates the remote branch);
 *  - `onlyOn`: what no branch, tag or HEAD has once `refs` (full names) are
 *    deleted;
 *  - `rebase`: what `git rebase onto` replays of `branch` (no merges, and no
 *    commit whose change `onto` already has). */
export type CommitRange =
  | { kind: 'between'; from: string; to: string }
  | { kind: 'notOnRemote'; remote: string; to: string }
  | { kind: 'onlyOn'; refs: string[] }
  | { kind: 'rebase'; onto: string; branch: string };

/** How far a list of a CommitRange got: its last commit, and how many it has. */
export interface CommitRangeEnd {
  hash: string;
  count: number;
}

/** Some of the commits in a CommitRange, newest first; `total` counts them all.
 *  `restarted`: the range changed since the ones asked to go on from, and these
 *  are its first again. */
export interface CommitRangePage {
  commits: Commit[];
  total: number;
  restarted?: boolean;
}

/** Where a tag is pushed to or deleted from: one remote, or all without a name. */
export interface TagRemotes {
  remote?: string;
}

/** The push of a tag. `commitsFirst` pushes `branch` up to the tagged commit
 *  before it: to its upstream, or to the branch of its own name on `remote`. */
export type TagPush = TagRemotes | { remote: string; commitsFirst: { branch: string; toUpstream: boolean } };

/** What a push of a tag finds on the remotes, as of the last fetch. */
export interface TagPushCheck {
  /** The remotes no branch of which has the tagged commit, and how many commits they lack. */
  missingOn: { remote: string; commits: number }[];
  /** The local branches that could bring it there, the one checked out first.
   *  Not looked up when nothing is missing. */
  branches: string[];
}

/** A repository the workspace scan found, as the repo picker lists it. */
export type RepoType = 'root' | 'submodule' | 'nested';

export interface RepoInfo {
  path: string;
  name: string;
  type: RepoType;
}

/** What the details show the changes of: a commit against its first parent, or
 *  two refs compared (`ref2` null for the working tree). */
export type ShownChanges = { hash: string } | { ref1: string; ref2: string | null };

/** What an external diff shows: also what is staged or isn't. */
export type ExternalDiffTarget = ShownChanges | { staged: boolean };

/** The views of the graph tab, of which it shows one. */
export type PanelView = 'graph' | 'pipelines' | 'log' | 'stats';
