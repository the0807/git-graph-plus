import { buildFullGraph } from '../../git/git-graph-builder';
import { logWarning } from '../../utils/log';
import type { MessageHandlers } from './context';

/** Reads the whole history rather than the loaded part: the graph's search, a file's history. */
export const historyHandlers = {
  searchHistory: async (ctx, message) => {
    const { requestId, query } = message.payload;
    // It runs as the user types, next to the search of the loaded commits: the
    // search box says when it failed, instead of an error bar at every pause.
    const matches = await ctx.gitService.searchHistory(query).catch((err: unknown) => {
      logWarning('searching the history failed', err);
      return { hashes: [], truncated: false, pathsSkipped: false, failed: true };
    });
    ctx.post({ type: 'historyMatches', payload: { requestId, ...matches } });
  },

  getFileHistory: async (ctx, message) => {
    const { path, from } = message.payload;
    // Shares the log sequence guard, ticketed before the first read: a getLog
    // or a refresh that arrives meanwhile supersedes the list.
    const seq = ctx.sequences.log.issue();
    const { hashes, truncated, paths: names } = await ctx.gitService.fileHistory(path, from);
    if (!ctx.sequences.log.isCurrent(seq)) return;
    const { commits, onHead } = await ctx.gitService.listCommits(hashes);
    if (!ctx.sequences.log.isCurrent(seq)) return;
    // Without the commits between them the lines would lead nowhere: each row
    // is drawn on its own, while the commits keep their real parents.
    const { paths, links, dots, commitLeftMargin } = buildFullGraph(commits.map(c => ({ ...c, parents: [] })), ctx.makeBranchColorResolver());
    ctx.post({
      type: 'logData',
      // Without a limit: the webview keeps the normal graph's, to reload with.
      payload: { commits, hasMore: false, paths, links, dots, commitLeftMargin, slice: { kind: 'file', path, truncated, paths: names, onHead } },
    });
  },
} satisfies MessageHandlers;
