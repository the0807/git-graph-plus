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
      return { hashes: [], truncated: false, failed: true };
    });
    ctx.post({ type: 'historyMatches', payload: { requestId, ...matches } });
  },

  getFileHistory: async (ctx, message) => {
    const { requestId, path, from } = message.payload;
    try {
      ctx.post({ type: 'fileHistoryData', payload: { requestId, ...await ctx.gitService.fileHistory(path, from) } });
    } catch (err) {
      ctx.post({ type: 'fileHistoryData', payload: { requestId, hashes: [], paths: {}, truncated: false, failed: true } });
      throw err;
    }
  },
} satisfies MessageHandlers;
