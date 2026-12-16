import * as vscode from 'vscode';
import { readInitialCommitCount, readShowReflogCommits, readAvatarMode, readGraphSortOrder } from '../../utils/config';
import { buildFullGraph } from '../../git/git-graph-builder';
import { expandableMerges } from '../../git/commit-filter';
import { windowLog } from '../../git/log-window';
import { AVATAR_SIZE } from '../../services/avatar-cache';
import { localAvatar } from '../../services/local-avatar';
import { t } from '../../utils/l10n';
import { logWarning } from '../../utils/log';
import { samePath } from '../../utils/path';
import type { MessageHandlers } from './context';

/** The graph view: loading the log, folding and filtering it, search, reflog, stats, repo switching. */
export const logHandlers = {
  webviewReady: (ctx) => {
    ctx.postInitialSettings();
  },

  getLog: async (ctx, message) => {
    const sortOrder = readGraphSortOrder();
    const requestedLimit = message.payload.limit ?? readInitialCommitCount();
    ctx.currentLimit = requestedLimit;
    // On first load, apply saved filter if the webview didn't specify one.
    const effectiveFilter = ctx.isFirstGetLog && message.payload.remoteFilter === undefined
      ? ctx.savedFilters().remote
      : message.payload.remoteFilter;
    const effectiveBranchFilter = ctx.isFirstGetLog && message.payload.branches === undefined
      ? ctx.savedFilters().branches
      : message.payload.branches;
    ctx.isFirstGetLog = false;
    ctx.restoreGraphState();
    ctx.currentRemoteFilter = effectiveFilter;
    ctx.currentBranchFilter = effectiveBranchFilter;
    const seq = ctx.sequences.log.issue();
    const branchFilter = await ctx.resolveBranchFilter(effectiveBranchFilter);
    const logPayload = { ...message.payload, remoteFilter: effectiveFilter, branches: branchFilter, limit: requestedLimit + 1, sortOrder, includeReflog: readShowReflogCommits() };
    const [allFetched, logBranches] = await Promise.all([
      ctx.gitService.log(logPayload),
      ctx.gitService.branches(),
    ]);
    if (!ctx.sequences.log.isCurrent(seq)) return;
    const { commits, hasMore } = windowLog(allFetched, requestedLimit);
    ctx.post({
      type: 'logData',
      payload: ctx.buildLogPayload(commits, logBranches, hasMore, effectiveFilter, branchFilter, requestedLimit),
    });
  },

  setSimplifyGraph: (ctx, message) => {
    ctx.simplifyGraph = message.payload.enabled === true;
    ctx.postFilteredLog();
  },

  setMergeCollapsed: (ctx, message) => {
    if (message.payload.collapsed) ctx.collapsedMerges.add(message.payload.hash);
    else ctx.collapsedMerges.delete(message.payload.hash);
    ctx.postFilteredLog();
  },

  setAllMergesCollapsed: (ctx, message) => {
    ctx.collapsedMerges = message.payload.collapsed && ctx.rawLog
      ? expandableMerges(ctx.rawLog.commits)
      : new Set();
    ctx.postFilteredLog();
  },

  revealHidden: (ctx, message) => {
    ctx.unhide(message.payload.hash);
    ctx.postFilteredLog();
  },

  revealCommitInGraph: async (ctx, message) => {
    // Reflog "Show in Graph" for a commit outside the loaded window
    // (older or dangling). Resolve the hash first so an unknown/stale
    // entry produces a clean error instead of a git failure, then walk
    // history from that commit alone and pin the resulting slice.
    const [found, stashes] = await Promise.all([
      ctx.gitService.searchByHash(message.payload.hash),
      ctx.gitService.stashList(),
    ]);
    if (!found) {
      ctx.post({ type: 'error', payload: { message: t('commitNotFound', message.payload.hash) } });
      return;
    }
    // A stash isn't reachable from its own ancestry walk the way the graph
    // draws it, so pin from its base commit; insertStashRows then shows
    // the stash attached right above that base.
    const pinnedStash = stashes.find(s => s.hash === found.hash);
    const pinnedStart = pinnedStash?.parentHash ?? found.hash;
    const pinnedLimit = readInitialCommitCount();
    const pinnedOptions = { sortOrder: readGraphSortOrder() };
    // Share the log sequence guard: a normal getLog/refresh arriving
    // while this fetch is in flight supersedes the pinned response.
    const pinnedSeq = ctx.sequences.log.issue();
    const pinnedCommits = await ctx.gitService.logPinnedCommit(pinnedStart, pinnedLimit, pinnedOptions);
    if (!ctx.sequences.log.isCurrent(pinnedSeq)) return;
    const pinnedColorResolver = ctx.makeBranchColorResolver();
    const pinnedGraph = pinnedCommits.length > 0
      ? buildFullGraph(pinnedCommits, pinnedColorResolver)
      : { paths: [], links: [], dots: [], commitLeftMargin: [] };
    ctx.post({
      type: 'logData',
      payload: {
        commits: pinnedCommits,
        hasMore: false,
        // Keep the normal graph's window size, not the slice's: Clear
        // reloads with this limit, so history the user had loaded with
        // "Load more" comes back instead of resetting to the default.
        currentLimit: ctx.currentLimit || pinnedLimit,
        paths: pinnedGraph.paths,
        links: pinnedGraph.links,
        dots: pinnedGraph.dots,
        commitLeftMargin: pinnedGraph.commitLeftMargin,
        pinnedHash: found.hash,
      },
    });
  },

  getBranches: async (ctx) => {
    // Follow the repository's own bisect state so a bisect started or
    // reset in a terminal shows/clears the banner like a UI-driven one.
    const [branchData, bisect] = await Promise.all([
      ctx.fetchBranchData(),
      ctx.readBisectState(),
    ]);
    ctx.post({ type: 'branchData', payload: branchData });
    ctx.post({ type: 'bisectState', payload: { message: bisect } });
    ctx.processPendingModal();
    ctx.processPendingReveal();
  },

  getRepoList: async (ctx, message) => {
    // Only a manual refresh rescans the workspace. The webview's request on
    // mount gets the scan the panel already started (or its cached result).
    await ctx.sendRepoList(message.payload?.rescan === true);
  },

  toggleReflogCommits: async (_ctx, message) => {
    // Search-bar toggle (#64). Persist it as a setting, in the most
    // specific scope that already defines it (otherwise a workspace value
    // would silently override a global write); the configuration
    // listener then re-posts the state and refreshes the graph.
    const reflogCfg = vscode.workspace.getConfiguration('gitGraphPlus');
    const scope = reflogCfg.inspect<boolean>('showReflogCommits');
    const target = scope?.workspaceFolderValue !== undefined
      ? vscode.ConfigurationTarget.WorkspaceFolder
      : scope?.workspaceValue !== undefined
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    await reflogCfg.update('showReflogCommits', message.payload.enabled === true, target);
  },

  searchCommits: async (ctx, message) => {
    // sequences.search guards against a stale response overwriting a
    // newer one when the user types fast. Same pattern as getLog.
    const seq = ctx.sequences.search.issue();
    const results = await ctx.gitService.searchCommits(message.payload.query, {
      author: message.payload.author,
      after: message.payload.after,
      before: message.payload.before,
    });
    if (!ctx.sequences.search.isCurrent(seq)) return;
    ctx.post({ type: 'searchResults', payload: { commits: results } });
  },

  searchByHash: async (ctx, message) => {
    const seq = ctx.sequences.search.issue();
    const found = await ctx.gitService.searchByHash(message.payload.hash);
    if (!ctx.sequences.search.isCurrent(seq)) return;
    ctx.post({ type: 'searchResults', payload: { commits: found ? [found] : [] } });
  },

  searchByFile: async (ctx, message) => {
    const seq = ctx.sequences.search.issue();
    const results = await ctx.gitService.searchByFile(message.payload.file);
    if (!ctx.sequences.search.isCurrent(seq)) return;
    ctx.post({ type: 'searchResults', payload: { commits: results } });
  },

  getActivityLog: (ctx) => {
    ctx.post({ type: 'activityLogData', payload: ctx.gitService.getActivityLog() });
  },

  getReflog: async (ctx, message) => {
    const { limit = 200, ref = 'HEAD', requestId } = message.payload;
    const seq = ctx.sequences.reflog.issue();
    const result = await ctx.gitService.getReflog(limit, ref).catch((err: unknown) => {
      logWarning('reading the reflog failed', err);
      return { entries: [], hasMore: false, failed: true };
    });
    if (!ctx.sequences.reflog.isCurrent(seq)) return;
    ctx.post({ type: 'reflogData', payload: { requestId, ...result } });
  },

  // --- Statistics ---
  getStats: async (ctx, message) => {
    const seq = ctx.sequences.stats.issue();
    const stats = await ctx.gitService.stats().catch((err: unknown) => {
      logWarning('reading the statistics failed', err);
      return null;
    });
    if (!ctx.sequences.stats.isCurrent(seq)) return;
    ctx.post({ type: 'statsData', payload: { requestId: message.payload.requestId, stats } });
  },

  // --- Avatar (cached in the extension host; see AvatarCache) ---
  getAvatars: async (ctx, message) => {
    // One reply per email as soon as it resolves, so a slow Gravatar fetch
    // doesn't hold back the others. The reply names the mode it was resolved
    // in, so the webview can drop one that lands after a switch to local/off.
    const mode = readAvatarMode();
    await Promise.all(message.payload.emails.map(async email => {
      const dataUri = mode === 'online'
        ? await ctx.fetchOnlineAvatar(email)
        : mode === 'local' ? localAvatar(email, AVATAR_SIZE) : null;
      ctx.post({ type: 'avatarData', payload: { email, mode, dataUri } });
    }));
  },

  // --- Repo Switch ---
  switchRepo: async (ctx, message) => {
    const newPath = message.payload.path;
    // Constrain to repos we discovered for the workspace. Without this
    // guard the webview could point the extension at any directory on
    // disk and every subsequent git command would run there.
    if (typeof newPath !== 'string' || newPath.length === 0) {
      throw new Error('Invalid path for switchRepo');
    }
    const repo = ctx.cachedRepos.find(r => samePath(r.path, newPath));
    if (!repo) {
      throw new Error(`Repo not in discovered list: ${newPath}`);
    }
    // The discovered spelling, so the repo list's active entry matches it.
    ctx.swapRepo(repo.path);

    // Update repo list in webview with cached repos but new active path.
    // Send this BEFORE refreshAll so the dropdown updates instantly.
    ctx.post({
      type: 'repoList',
      payload: { repos: ctx.cachedRepos, active: ctx.repoPath },
    });

    await ctx.refreshAll();
  },

  setUiPref: (ctx, message) => {
    ctx.saveUiPrefs(message.payload);
  },
} satisfies MessageHandlers;
