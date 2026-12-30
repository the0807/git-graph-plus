import { ForgeError } from './http';
import { GRAPHQL_PATH, quoted } from './graphql';
import type { ForgeRequest, Project, RequestApi, RequestNote, Send } from './types';

// The pull requests of GitHub and the merge requests of GitLab, by their branch.

/** The most both forges give in one request. */
const PER_PAGE = 100;
/** Forks can have many of one name, as `main`. */
const PER_BRANCH = 10;
const BRANCHES_PER_QUERY = 40;

async function ask<T>(send: Send, root: 'repository' | 'project', query: string): Promise<T> {
  const { data } = JSON.parse(await send({ method: 'POST', path: GRAPHQL_PATH, body: { query } })) as { data?: Record<string, T | null> | null };
  // It answers 200 for a query that failed too.
  const value = data?.[root];
  if (!value) throw new ForgeError('failed', 'The query failed');
  return value;
}

// --- GitHub ---

interface GithubNode {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  isDraft: boolean;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  /** Null once deleted. */
  headRepository: { nameWithOwner: string } | null;
  updatedAt: string;
  mergeable: string;
}

/** The fields we read of one in GitHub's REST API. */
interface GithubPull {
  number: number;
  title: string;
  html_url: string;
  draft?: boolean;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { full_name: string } };
  updated_at: string;
}

const GITHUB_FIELDS = 'nodes { number title url state isDraft headRefName headRefOid baseRefName headRepository { nameWithOwner } updatedAt mergeable }';

const fromGithub = (node: GithubNode): ForgeRequest => ({
  number: `#${node.number}`,
  title: node.title,
  url: node.url,
  state: node.state === 'MERGED' ? 'merged' : node.state === 'CLOSED' ? 'closed' : node.isDraft ? 'draft' : 'open',
  notes: node.state === 'OPEN' && node.mergeable === 'CONFLICTING' ? ['conflicts'] : [],
  hash: node.headRefOid,
  repo: node.headRepository?.nameWithOwner ?? '',
  branch: node.headRefName,
  base: node.baseRefName,
  updatedAt: node.updatedAt,
});

const REVIEWS: Readonly<Record<string, RequestNote>> = { CHANGES_REQUESTED: 'changes-requested' };

function githubRequests(project: Project, send: Send, signedIn: boolean): RequestApi {
  const [name, ...owner] = project.path.split('/').reverse();
  const query = <T>(fields: string) => ask<T>(send, 'repository', `query { repository(owner: ${quoted(owner.reverse().join('/'))}, name: ${quoted(name)}) {\n${fields}\n} }`);
  // GitHub answers queries only with a login. Its REST API takes 50 times as
  // much for the same list.
  if (!signedIn) {
    return {
      ofBranches: null,
      reviews: null,
      async listOpen() {
        const path = `/repos/${project.path.split('/').map(encodeURIComponent).join('/')}/pulls?state=open&sort=updated&direction=desc&per_page=${PER_PAGE}`;
        const pulls = JSON.parse(await send({ method: 'GET', path })) as GithubPull[];
        return {
          path: pulls[0]?.base.repo.full_name ?? null,
          complete: pulls.length < PER_PAGE,
          requests: pulls.map(({ number, title, html_url: url, draft, head, base, updated_at: updatedAt }) => ({
            number: `#${number}`, title, url, state: draft ? 'draft' : 'open', notes: [], hash: head.sha, repo: head.repo?.full_name ?? '', branch: head.ref, base: base.ref, updatedAt,
          })),
        };
      },
    };
  }
  const latest = 'orderBy: { field: UPDATED_AT, direction: DESC }';
  return {
    async listOpen() {
      const { nameWithOwner: path, pullRequests } = await query<{ nameWithOwner: string; pullRequests: { nodes: GithubNode[]; pageInfo: { hasNextPage: boolean } } }>(
        `nameWithOwner pullRequests(states: OPEN, first: ${PER_PAGE}, ${latest}) { ${GITHUB_FIELDS} pageInfo { hasNextPage } }`);
      return { path, requests: pullRequests.nodes.map(fromGithub), complete: !pullRequests.pageInfo.hasNextPage };
    },
    async ofBranches(names) {
      const found: ForgeRequest[] = [];
      for (let from = 0; from < names.length; from += BRANCHES_PER_QUERY) {
        const answer = await query<Record<string, { nodes: GithubNode[] }>>(names.slice(from, from + BRANCHES_PER_QUERY)
          .map((branch, i) => `b${i}: pullRequests(headRefName: ${quoted(branch)}, first: ${PER_BRANCH}, ${latest}) { ${GITHUB_FIELDS} }`).join('\n'));
        found.push(...Object.values(answer).flatMap(({ nodes }) => nodes.map(fromGithub)));
      }
      return found;
    },
    async reviews(numbers) {
      const answer = await query<Record<string, { reviewDecision: string | null } | null>>(
        numbers.map((number, i) => `r${i}: pullRequest(number: ${parseInt(number.slice(1), 10)}) { reviewDecision }`).join('\n'));
      return new Map(numbers.map((number, i) => [number, REVIEWS[answer[`r${i}`]?.reviewDecision ?? ''] ?? null]));
    },
  };
}

// --- GitLab ---

interface GitlabNode {
  iid: string;
  title: string;
  webUrl: string;
  draft: boolean;
  state: string;
  sourceBranch: string;
  targetBranch: string;
  diffHeadSha: string | null;
  /** Null once deleted, or when it is private. */
  sourceProject: { fullPath: string } | null;
  conflicts: boolean;
  reviewers: { nodes: { mergeRequestInteraction: { reviewState: string } | null }[] } | null;
  updatedAt: string;
}

const GITLAB_FIELDS = 'nodes { iid title webUrl draft state sourceBranch targetBranch diffHeadSha sourceProject { fullPath } conflicts reviewers { nodes { mergeRequestInteraction { reviewState } } } updatedAt }';

function gitlabNotes({ state, conflicts, reviewers }: GitlabNode): RequestNote[] {
  if (state !== 'opened') return [];
  const requested = reviewers?.nodes.some(({ mergeRequestInteraction }) => mergeRequestInteraction?.reviewState === 'REQUESTED_CHANGES');
  return [...(requested ? ['changes-requested' as const] : []), ...(conflicts ? ['conflicts' as const] : [])];
}

const fromGitlab = (node: GitlabNode): ForgeRequest => ({
  number: `!${node.iid}`,
  title: node.title,
  url: node.webUrl,
  state: node.state === 'merged' || node.state === 'closed' ? node.state : node.draft ? 'draft' : 'open',
  notes: gitlabNotes(node),
  hash: node.diffHeadSha ?? '',
  repo: node.sourceProject?.fullPath ?? '',
  branch: node.sourceBranch,
  base: node.targetBranch,
  updatedAt: node.updatedAt,
});

function gitlabRequests(project: Project, send: Send): RequestApi {
  const query = <T>(fields: string) => ask<T>(send, 'project', `query { project(fullPath: ${quoted(project.path)}) {\n${fields}\n} }`);
  return {
    reviews: null,
    async listOpen() {
      const { fullPath: path, mergeRequests } = await query<{ fullPath: string; mergeRequests: { nodes: GitlabNode[]; pageInfo: { hasNextPage: boolean } } }>(
        `fullPath mergeRequests(state: opened, sort: UPDATED_DESC, first: ${PER_PAGE}) { ${GITLAB_FIELDS} pageInfo { hasNextPage } }`);
      return { path, requests: mergeRequests.nodes.map(fromGitlab), complete: !mergeRequests.pageInfo.hasNextPage };
    },
    async ofBranches(names) {
      const found: ForgeRequest[] = [];
      for (let from = 0; from < names.length; from += BRANCHES_PER_QUERY) {
        const branches = JSON.stringify(names.slice(from, from + BRANCHES_PER_QUERY));
        const answer = await query<Record<string, { nodes: GitlabNode[] }>>(['opened', 'merged', 'closed']
          .map(state => `${state}: mergeRequests(state: ${state}, sort: UPDATED_DESC, sourceBranches: ${branches}, first: ${PER_PAGE}) { ${GITLAB_FIELDS} }`).join('\n'));
        found.push(...Object.values(answer).flatMap(({ nodes }) => nodes.map(fromGitlab)));
      }
      return found;
    },
  };
}

export function requestApi(project: Project, send: Send, signedIn: boolean): RequestApi {
  return project.forge === 'github' ? githubRequests(project, send, signedIn) : gitlabRequests(project, send);
}
