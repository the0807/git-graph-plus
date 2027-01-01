import { assertId } from './api-pages';
import { GRAPHQL_PATH, quoted } from './graphql';
import { ForgeError } from './http';
import type { Project, Send } from './types';
import { parseWorkflow, workflowSource, type SourceRun, type Workflow, type WorkflowSource } from './workflow-file';

interface Blob {
  /** Null for a binary file. */
  text?: string | null;
  isTruncated?: boolean;
}

/** GitHub runs no more in one run. */
const MAX_CALLED = 50;
/** Of all files of a run together: reading them holds everything up. */
const MAX_TEXT = 512 * 1024;

export const repoPath = (project: Project) => `/repos/${project.path.split('/').map(encodeURIComponent).join('/')}`;

/** A pull request, with a file as its base has it now. */
interface Request {
  headRefOid: string;
  /** Null once the branch is deleted. */
  baseRef: { target: { file?: { object: Blob | null } | null } | null } | null;
}

/** Those a branch can have had, the latest first. */
const MAX_REQUESTS = 10;

const textOf = (blob: Blob | null | undefined) => (blob?.isTruncated ? null : blob?.text ?? null);

/** The texts of some files at commits, null for one that isn't there; and for
 *  `request`, what the bases of the pull requests of that commit have. */
async function readFiles(project: Project, send: Send, files: readonly { sha: string; path: string }[], request?: { branch: string; sha: string; path: string }): Promise<{ texts: (string | null)[]; bases: (string | null)[] }> {
  const [owner, name] = project.path.split('/');
  const fields = files.map(({ sha, path }, i) => `f${i}: object(expression: ${quoted(`${sha}:${path}`)}) { ... on Blob { text isTruncated } }`).join('\n');
  const requests = request ? `\nrequests: pullRequests(headRefName: ${quoted(request.branch)}, first: ${MAX_REQUESTS}, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { headRefOid baseRef { target { ... on Commit { file(path: ${quoted(request.path)}) { object { ... on Blob { text isTruncated } } } } } } } }` : '';
  const query = `query { repository(owner: ${quoted(owner)}, name: ${quoted(name)}) {\n${fields}${requests}\n} }`;
  const { data } = JSON.parse(await send({ method: 'POST', path: GRAPHQL_PATH, body: { query } })) as { data?: { repository?: (Record<string, Blob | null> & { requests?: { nodes: Request[] } }) | null } | null };
  // It answers 200 for a query that failed too.
  const found = data?.repository;
  if (!found) throw new ForgeError('failed', 'The query failed');
  return {
    texts: files.map((_, i) => textOf(found[`f${i}`])),
    bases: (found.requests?.nodes ?? []).filter(({ headRefOid }) => headRefOid === request?.sha).map(({ baseRef }) => textOf(baseRef?.target?.file?.object)),
  };
}

/** One file without GraphQL, which needs a login. */
async function readFile(project: Project, send: Send, { sha, path }: { sha: string; path: string }): Promise<string> {
  const file = JSON.parse(await send({ method: 'GET', path: `${repoPath(project)}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(sha)}` })) as { content?: string };
  return Buffer.from(file.content ?? '', 'base64').toString('utf8');
}

async function readSource(project: Project, send: Send, { sha, path, called, sameAt, sameAtBaseOf: branch }: WorkflowSource): Promise<{ main: string | null; called: (readonly [string, string | null])[] } | null> {
  const own = [{ sha, path }, ...(sameAt === undefined ? [] : [{ sha: sameAt, path }])];
  const paths = called.slice(0, MAX_CALLED);
  let texts: (string | null)[];
  let bases: (string | null)[] = [];
  try {
    ({ texts, bases } = await readFiles(project, send, [...own, ...paths.map(path => ({ sha, path }))], branch === undefined ? undefined : { branch, sha, path }));
  } catch (err) {
    if (!(err instanceof ForgeError && (err.kind === 'unauthorized' || err.kind === 'forbidden'))) throw err;
    // The base stays unknown.
    if (branch !== undefined) return null;
    texts = await Promise.all(own.map(file => readFile(project, send, file)));
  }
  const [main] = texts;
  // A commit can be in several pull requests.
  const same = branch === undefined ? sameAt === undefined || texts[1] === main : bases.length > 0 && bases.every(text => text === main);
  return { main: same ? main : null, called: paths.map((path, i) => [path, texts[own.length + i] ?? null] as const) };
}

/** What the workflow file of a run says, with those it calls; null where it
 *  isn't certain which file ran, or `needs-login` where a login could tell. */
export async function readWorkflow(project: Project, send: Send, runId: string): Promise<Workflow | 'needs-login' | null> {
  const run = JSON.parse(await send({ method: 'GET', path: `${repoPath(project)}/actions/runs/${assertId(runId)}` })) as SourceRun;
  const source = workflowSource(run);
  if (!source) return null;
  const files = await readSource(project, send, source);
  if (!files) return 'needs-login';
  const { main, called } = files;
  const jobs = main === null ? null : parseWorkflow(main);
  if (!jobs) return null;
  let left = MAX_TEXT;
  const read = called.flatMap(([path, text]) => {
    if (text === null || text.length > left) return [];
    left -= text.length;
    const jobs = parseWorkflow(text);
    return jobs ? [[path, jobs] as const] : [];
  });
  return { jobs, called: Object.fromEntries(read) };
}
