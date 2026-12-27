/** How many runs one request asks for. */
export const RUNS_PER_PAGE = 50;
/** A forge can take longer the more runs it is asked for: these come first. */
export const FEW_RUNS = 20;
/** The most both forges give in one request. */
const JOBS_PER_PAGE = 100;
/** A stop for a pipeline with an absurd number of jobs. */
const MAX_JOB_PAGES = 10;

/** Every item of a list the forge gives in pages of 100. */
export async function readAllPages<T>(read: (query: string) => Promise<T[]>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= MAX_JOB_PAGES; page++) {
    const next = await read(`per_page=${JOBS_PER_PAGE}&page=${page}`);
    items.push(...next);
    if (next.length < JOBS_PER_PAGE) break;
  }
  return items;
}

/** An id from the webview, checked before it becomes part of a request's path. */
export function assertId(id: string): string {
  if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error('Not a pipeline or job id');
  return id;
}

/** `match` as the rest of a URL's query. */
export const matchQuery = (match: Readonly<Record<string, string>> = {}): string =>
  Object.entries(match).map(([name, value]) => `&${name}=${encodeURIComponent(value)}`).join('');
