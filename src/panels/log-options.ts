import type { LogOptions } from '../git/types';
import { readGraphSortOrder, readShowReflogCommits } from '../utils/config';

/** The git log options for a graph window of `limit` commits, shared by
 *  getLog and refresh. One commit more is read, so `windowLog` can tell
 *  whether there is more history to load. */
export function graphLogOptions(limit: number, remoteFilter: string[] | undefined, branches: string[] | undefined): LogOptions {
  return { limit: limit + 1, sortOrder: readGraphSortOrder(), remoteFilter, branches, includeReflog: readShowReflogCommits() };
}
