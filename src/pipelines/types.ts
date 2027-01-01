import type { Workflow } from './workflow-file';

// CI pipelines as Git Graph+ shows them, whichever forge runs them (GitHub's
// workflow runs, GitLab's pipelines). The webview imports these types too.

export type PipelineState = 'passed' | 'failed' | 'running' | 'pending' | 'canceled';

/** What somebody has to do before it goes on: start a manual job (GitLab), or
 *  let a deployment or a new contributor's run go ahead (GitHub). */
export type Hold = 'manual' | 'approval';

export interface PipelineRun {
  id: string;
  /** Empty where the forge gives a pipeline no name (GitLab). */
  name: string;
  /** The number people know it by. */
  number: string;
  state: PipelineState;
  /** Pending until somebody acts. */
  onHold?: Hold;
  /** A branch, a tag, or for a merge request `!12`. A pull request has its
   *  branch, `owner:branch` in a fork. */
  ref: string;
  refKind: 'branch' | 'tag' | 'request';
  hash: string;
  /** The commit's subject; empty where the list lacks it (GitLab). */
  title: string;
  actor: string;
  startedAt: string;
  /** Null until it ends, and when nobody knows when it did. */
  finishedAt: string | null;
  url: string;
  /** Tells the workflows of one commit apart. */
  workflow: string;
  /** How often it ran, where that is more than once (GitHub). */
  attempt?: number;
}

/** One time a run ran (GitHub). */
export type RunAttempt = Pick<PipelineRun, 'state' | 'startedAt' | 'finishedAt' | 'url'> & { attempt: number };

export interface PipelineStep {
  name: string;
  state: PipelineState;
  startedAt: string | null;
  finishedAt: string | null;
}

/** What can be done with one job; `start` is for a manual one (GitLab). */
export type JobAction = 'rerun' | 'cancel' | 'start';

export interface PipelineJob {
  id: string;
  name: string;
  stage: string | null;
  state: PipelineState;
  /** It never ran, rather than being canceled. */
  skipped?: true;
  /** Pending until somebody acts, which may be never. */
  onHold?: Hold;
  /** Its failure doesn't fail the pipeline. */
  allowFailure: boolean;
  /** Since when it could run but for a free runner; null where that isn't known. */
  queuedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  url: string;
  /** It starts another pipeline rather than run on a runner, so it has no log
   *  (GitLab); null until that is there. */
  trigger?: { url: string | null };
  /** What the job's state allows; a GitHub run has to end first. */
  offers?: JobAction;
  /** Empty where the forge doesn't report them (GitLab). */
  steps: PipelineStep[];
  /** The jobs it ran as before it was retried, the latest first (GitLab). */
  earlier?: PipelineJob[];
  /** The names of the jobs it waits for (GitLab); GitHub's are in the graph. */
  needs?: string[];
}

/** Jobs of a run that are one in its workflow file: several for a matrix. */
export interface JobNode {
  id: string;
  title: string;
  jobIds: string[];
  /** Instead of those: one that GitHub doesn't list. It was skipped with the
   *  job that calls its workflow, or is still to come. */
  unlisted?: { name: string; skipped: boolean };
  /** Ids of nodes. */
  needs: string[];
  matrix?: true;
  /** Its failure doesn't fail the run. */
  mayFail?: true;
  /** One that calls a workflow, or one of that workflow, which was skipped. */
  skippedCall?: true;
}

/** What each job of a run waits for (GitHub). */
export interface JobGraph {
  nodes: JobNode[];
}

/** `all` runs it again as a whole; on GitLab, a new pipeline on the ref. */
export type RerunScope = 'failed' | 'all';

export type PipelineForge = 'github' | 'gitlab';

/** A repository on its forge. */
export interface Project {
  forge: PipelineForge;
  /** With its port, if any. */
  host: string;
  apiBase: string;
  graphqlUrl: string;
  /** owner/repo; on GitLab with any subgroups. */
  path: string;
  webUrl: string;
}

export interface ApiRequest {
  method: 'GET' | 'POST';
  /** From `Project.apiBase`, or `GRAPHQL_PATH`. */
  path: string;
  body?: Record<string, string>;
}

/** Sends a request with the user's login and gives the response's body. */
export type Send = (request: ApiRequest) => Promise<string>;

/** A page of the latest runs; only those of a commit with `hash`. */
export interface RunsQuery {
  page?: number;
  hash?: string;
  /** Only the very latest, which are there sooner. */
  few?: boolean;
  /** What else they have to match, as the forge calls it. */
  match?: Readonly<Record<string, string>>;
}

/** What the user looks for among all of a remote's runs: those of any of these
 *  branches and tags (of all without one), and in any of these states. */
export interface RunsFilter {
  /** In a run's name, number, ref, commit or actor; empty for any. */
  text: string;
  refs: string[];
  /** Only those of pull or merge requests. */
  requestsOnly: boolean;
  states: PipelineState[];
}

/** GitHub's are told by its workflow file, GitLab's for each job by name. */
export type JobRelations = { workflow: Workflow } | { needs: Record<string, string[]> } | { needsLogin: true };

/** The jobs of a run, and what each waits for. */
export interface RunJobs {
  jobs: PipelineJob[];
  /** Null where that isn't certain, and on GitLab, whose jobs have their needs. */
  graph: JobGraph | null;
  /** What they wait for is still being read. */
  graphPending?: true;
  /** Only with a login can what they wait for be told. */
  needsLogin?: true;
}

export interface PipelineApi {
  /** The latest first. */
  listRuns(query: RunsQuery): Promise<{ runs: PipelineRun[]; hasMore: boolean }>;
  /** What to ask `listRuns` for to find these; no forge finds runs by a text. The answers may hold others too. */
  queriesFor(filter: Omit<RunsFilter, 'text'>): RunsQuery[];
  /** Of many commits with few requests; for the graph, so it leaves out the
   *  title and actor, and on GitHub a tag's name. */
  runsOfCommits(hashes: readonly string[]): Promise<PipelineRun[]>;
  /** Of the latest attempt, unless told. */
  jobs(runId: string, attempt?: number): Promise<PipelineJob[]>;
  /** What the jobs of a run wait for, the same in each attempt; null where that
   *  isn't certain. */
  relations(runId: string): Promise<JobRelations | null>;
  /** How a run went before attempt `latest`, the last ones first; empty where
   *  the forge has none (GitLab retries jobs). */
  attempts(runId: string, latest: number): Promise<RunAttempt[]>;
  log(jobId: string): Promise<string>;
  /** Whether the user may run pipelines again and cancel them. */
  mayChange(): Promise<boolean>;
  rerun(run: PipelineRun, scope: RerunScope): Promise<void>;
  cancel(runId: string): Promise<void>;
  /** GitHub can only run one again, and runs those that depend on it again too. */
  changeJob(jobId: string, action: JobAction): Promise<void>;
}

export type RequestState = 'open' | 'draft' | 'merged' | 'closed';

/** What is worth knowing of an open one. */
export type RequestNote = 'changes-requested' | 'conflicts';

/** A pull request, or a merge request on GitLab, on its branch. */
export interface BranchRequest {
  /** As its forge writes it: `#12`, or `!12` on GitLab. */
  number: string;
  title: string;
  url: string;
  state: RequestState;
  notes: RequestNote[];
  /** The last commit it has. */
  hash: string;
}

/** One as its forge gives it. */
export interface ForgeRequest extends BranchRequest {
  /** The repository its branch is in, as `Project.path`: a fork, maybe. */
  repo: string;
  branch: string;
  /** The branch it goes into. */
  base: string;
  /** A review changes it too. */
  updatedAt: string;
}

/** One on a branch of a remote. */
export interface PlacedRequest extends BranchRequest {
  remote: string;
  branch: string;
}

/** The pull requests of the active repository's branches. */
export interface PullRequestsData {
  /** The open ones that changed last. */
  open: PlacedRequest[];
  /** Whether others are found by their branch, which the webview asks for as it comes into view. */
  searches: boolean;
}

export interface RequestApi {
  /** The open ones that changed last; `complete` when there are no others.
   *  `path` is the repository's as it is now, null when the answer doesn't say. */
  listOpen(): Promise<{ path: string | null; requests: ForgeRequest[]; complete: boolean }>;
  /** Those of branches by these names, of forks too; null when
   *  the forge doesn't look them up without a login. */
  ofBranches: ((names: readonly string[]) => Promise<ForgeRequest[]>) | null;
  /** What the reviews of these say, by number; null where the others tell it,
   *  or nobody does. GitHub takes 8 seconds for 100 of them. */
  reviews: ((numbers: readonly string[]) => Promise<Map<string, RequestNote | null>>) | null;
}

/** Whether a run's ref is a tag, which the forges' lists don't say. */
export type IsTag = (ref: string, hash: string) => boolean;

/** `offline`: no answer. `rate-limited`: ask again later. `expired`: it was
 *  there, as a log GitHub no longer keeps. */
export type ForgeErrorKind = 'unauthorized' | 'forbidden' | 'not-found' | 'expired' | 'conflict' | 'rate-limited' | 'offline' | 'failed';

/** The forges' own programs. */
export type CliName = 'gh' | 'glab';

/** A line that GitHub starts a step with: one that runs something, the cleanup
 *  after an action, or the end of the job. */
export interface LogMark {
  line: number;
  /** To the second, as the steps' times are. */
  at: string;
  kind: 'run' | 'post' | 'end';
}

/** A part of a line with one of the terminal's 16 colors, or bold or dim:
 *  `style` is the color's number plus one (0: none), 32 for bold, 64 for dim. */
export type LogColor = readonly [line: number, start: number, end: number, style: number];

/** A job's log, ready to draw. */
export interface JobLogText {
  lines: string[];
  /** Only its end is here. */
  truncated: boolean;
  /** The indexes of the lines that say an error, or only look like it: a test
   *  of a failure prints one too. */
  errors: number[];
  /** Those of them that GitHub marks as errors; empty for GitLab, which has no
   *  such mark. */
  markedErrors: number[];
  /** Empty for GitLab, which has no steps. */
  marks: LogMark[];
  /** In the order of the text. */
  colors: LogColor[];
}

/** Why the runs on screen may be old, and when they can be asked for again. */
export interface PipelineProblem {
  kind: ForgeErrorKind;
  until?: number;
}

/** How the user can sign in. */
export interface LoginOffer {
  /** The editor can sign in to it. */
  canSignIn: boolean;
  /** The forge's program: the commands that install it (null: from its web
   *  page) and sign in to it. */
  cli: { name: CliName; installed: boolean; install: string | null; login: string };
  canRunInTerminal: boolean;
}

/** What the webview shows of one remote's pipelines. `remotes` are the ones
 *  that can have some. */
export type PipelinesData = { remotes: string[]; remote: string | null } & (
  | {
    state: 'ready'; forge: PipelineForge; host: string; webUrl: string; runs: PipelineRun[]; hasMore: boolean; problem?: PipelineProblem;
    /** The rest of the first page is on its way: only of commits made after this
     *  are all runs here. */
    coveredFrom?: string;
    /** Null once signed in. Without a login a public repository shows its
     *  runs and jobs, but no logs. */
    login: LoginOffer | null;
    /** Whether the user may run them again and cancel them; false until known. */
    mayChange: boolean;
  }
  | { state: 'disconnected'; forge: PipelineForge; host: string; webUrl: string; login: LoginOffer }
  | { state: 'unsupported'; host: string }
  | { state: 'no-remote' }
);

/** How the user wants to connect: with the editor, by installing or signing in
 *  to the forge's program, or (`retry`) by looking for a login again. */
export type ConnectHow = 'sign-in' | 'install' | 'login' | 'retry';
