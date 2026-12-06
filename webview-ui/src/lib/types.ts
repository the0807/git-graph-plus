// Mirrored types from extension for use in webview

export interface Commit {
  hash: string;
  abbreviatedHash: string;
  author: PersonInfo;
  committer: PersonInfo;
  subject: string;
  body: string;
  parents: string[];
  refs: Ref[];
  /** Present (true) only when reflog commits are shown and nothing but the
   *  reflog reaches this commit (#64); the graph dims it. */
  unreachable?: boolean;
}

/** Simplified 3-state mapping of git's `%G?` verification codes. */
export type SignatureStatus = 'good' | 'none' | 'unverified';

/** Line style used when drawing the commit graph (mirrors `gitGraphPlus.graphStyle`). */
export type GraphStyle = 'rounded' | 'angular';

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

export interface Ref {
  type: 'branch' | 'remote-branch' | 'tag' | 'head' | 'stash' | 'working-dir';
  name: string;
  remote?: string;
}

export interface GraphNode {
  commit: string;
  column: number;
  color: string;
  parents: ParentConnection[];
}

export interface ParentConnection {
  hash: string;
  column: number;
  color: string;
  waypoints?: Array<{ row: number; column: number }>;
}

export interface GraphPathData {
  points: Array<{ x: number; y: number }>;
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

export interface GraphDotData {
  center: { x: number; y: number };
  color: number;
  colorOverride?: string;
  type: 'default' | 'head' | 'merge';
  localOnly: boolean;
  remoteTip: boolean;
  /** Set on merges that can be folded. */
  fold?: 'collapsed' | 'expanded';
  /** Reflog-only commit (#64): drawn as a dashed hollow gray node. */
  unreachable?: boolean;
}

export interface CommitGraphData {
  commits: Commit[];
  graph: GraphNode[];
  paths?: GraphPathData[];
  links?: GraphLinkData[];
  dots?: GraphDotData[];
  commitLeftMargin?: number[];
  hasMore?: boolean;
  currentLimit?: number;
  /** Full hash the graph is pinned to (reflog "Show in Graph" on a commit
   *  outside the loaded window). Absent on normal log payloads. */
  pinnedHash?: string;
  /** Simplify (#95) is on. Absent on pinned payloads. */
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

export interface BranchInfo {
  name: string;
  current: boolean;
  remote?: string;
  upstream?: string;
  /** True when the branch still has upstream config but the tracked remote
   *  branch no longer exists (git reports the track field as "gone"). */
  upstreamGone?: boolean;
  ahead: number;
  behind: number;
  hash: string;
}

export interface RemoteInfo {
  name: string;
  fetchUrl: string;
  pushUrl: string;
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
}

export interface HeadInfo {
  /** True when HEAD is not on a branch (detached, or mid-rebase / bisect). */
  detached: boolean;
  /** Full commit hash HEAD points at; empty when HEAD is unborn. */
  hash: string;
}

export interface BranchData {
  head?: HeadInfo;
  branches: BranchInfo[];
  tags: TagInfo[];
  remotes: RemoteInfo[];
  stashes: StashEntry[];
  worktrees: WorktreeInfo[];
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
}

/** One identity scope's `user.name` / `user.email` (either may be unset). */
export interface UserIdentity {
  name: string | null;
  email: string | null;
}

/** git author identity per config scope; `effective` is what git resolves. */
export interface UserDetails {
  local: UserIdentity;
  global: UserIdentity;
  effective: UserIdentity;
}

export type UserConfigScope = 'local' | 'global';

export interface WorktreeInfo {
  path: string;
  hash: string;
  branch: string;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
  isMain: boolean;
}

export interface FlowConfig {
  productionBranch: string;
  developBranch: string;
  featurePrefix: string;
  releasePrefix: string;
  hotfixPrefix: string;
  versionTagPrefix: string;
}

export interface FlowStatus {
  installed: boolean;
  initialized: boolean;
  config: FlowConfig | null;
}

export interface FlowBranches {
  features: string[];
  releases: string[];
  hotfixes: string[];
}

export type FlowType = 'feature' | 'release' | 'hotfix';

export type InteractiveRebaseMode = 'ui' | 'classic';
