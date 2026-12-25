import { ForgeError } from './http';
import type { Send } from './types';

/** An ApiRequest's path for a GraphQL query, whose URL isn't under the API's;
 *  also what glab calls it. */
export const GRAPHQL_PATH = '/graphql';

const COMMIT_HASH = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** A commit from the webview, checked before it becomes part of a request. */
export function assertHash(hash: string): string {
  if (typeof hash !== 'string' || !COMMIT_HASH.test(hash)) throw new Error('Not a commit hash');
  return hash;
}

/** A string in a query: GraphQL's are written as JSON's. */
export const quoted = (text: string): string => JSON.stringify(text);

/**
 * Ask one thing of many commits, `size` in a query. `query` wraps the fields
 * of all, `field` is what is asked of one, and `root` names the object in the
 * answer that has them. Gives what came back for each commit that has any.
 */
export async function askCommits<T>(
  send: Send, hashes: readonly string[], size: number, root: string, query: (fields: string) => string, field: (hash: string) => string,
): Promise<Array<{ hash: string; value: T }>> {
  const found: Array<{ hash: string; value: T }> = [];
  for (let from = 0; from < hashes.length; from += size) {
    const batch = hashes.slice(from, from + size);
    const fields = batch.map((hash, i) => `c${i}: ${field(assertHash(hash))}`).join('\n');
    const answer = JSON.parse(await send({ method: 'POST', path: GRAPHQL_PATH, body: { query: query(fields) } })) as { data?: Record<string, Record<string, T | null> | null> | null };
    // It answers 200 for a query that failed too.
    const values = answer.data?.[root];
    if (!values) throw new ForgeError('failed', 'The query failed');
    batch.forEach((hash, i) => {
      const value = values[`c${i}`];
      if (value) found.push({ hash, value });
    });
  }
  return found;
}
