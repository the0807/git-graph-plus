import { assertId } from './api-pages';
import { GRAPHQL_PATH, quoted } from './graphql';
import { ForgeError } from './http';
import type { Project, Send } from './types';

interface NeedsPage {
  nodes: { name: string; needs: { nodes: { name: string }[] } | null }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

/** A stop for a pipeline with an absurd number of jobs, 100 a page. */
const MAX_PAGES = 10;

/** The names of the jobs each job of a pipeline waits for, which the REST API
 *  doesn't tell; null from a server too old to. */
export async function readNeeds(project: Project, send: Send, runId: string): Promise<Record<string, string[]> | null> {
  const id = assertId(runId);
  const needs = new Map<string, string[]>();
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = `query { project(fullPath: ${quoted(project.path)}) { pipeline(id: "gid://gitlab/Ci::Pipeline/${id}") { jobs(first: 100${after === null ? '' : `, after: ${quoted(after)}`}) { nodes { name needs { nodes { name } } } pageInfo { hasNextPage endCursor } } } } }`;
    const { data, errors } = JSON.parse(await send({ method: 'POST', path: GRAPHQL_PATH, body: { query } })) as { data?: { project?: { pipeline?: { jobs: NeedsPage | null } | null } | null } | null; errors?: { message?: string }[] };
    const jobs = data?.project?.pipeline?.jobs;
    if (!jobs) {
      // It answers 200 for a query that failed too; another time it may not.
      if (errors?.some(({ message }) => !message?.includes("doesn't exist"))) throw new ForgeError('failed', 'The query failed');
      return null;
    }
    for (const job of jobs.nodes) if (job.needs?.nodes.length) needs.set(job.name, job.needs.nodes.map(need => need.name));
    after = jobs.pageInfo.endCursor;
    if (!jobs.pageInfo.hasNextPage || after === null) break;
  }
  return Object.fromEntries(needs);
}
