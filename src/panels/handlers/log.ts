import * as vscode from 'vscode';
import { readInitialCommitCount, readAvatarMode, readGraphSortOrder } from '../../utils/config';
import { buildFullGraph, emptyGraph } from '../../git/git-graph-builder';
import { expandableMerges } from '../../git/commit-filter';
import { AVATAR_SIZE } from '../../services/avatar-cache';
import { localAvatar } from '../../services/local-avatar';
import { t } from '../../utils/l10n';
import { logWarning } from '../../utils/log';
import { samePath } from '../../utils/path';
import { packGraph } from '../log-payload';
import { panelStorage } from '../panel-storage';
import { fetchBranchData, readBisectState, shownRefs } from '../ref-data';
import { reportFailedLog } from '../operation-error';
import type { MessageHandlers, MessageOf, PanelContext } from './context';

/** Read the log for the window and filters the graph has now, and show it. */
async function showLog(ctx: PanelContext): Promise<void> {
  const { graph } = ctx;
  const { limit, remoteFilter, branchFilter } = graph;
  graph.await();
  const read = await graph.readLog(limit, remoteFilter, branchFilter, () => ctx.gitService.branches());
  if (!read.current) return;
  ctx.post({
    type: 'logData',
    payload: graph.windowedPayload(read.fetched, read.alongside, remoteFilter, read.filter, limit),
  });
  ctx.pipelines.onGraphShown();
  ctx.pullRequests.onGraphShown();
}

async function revealCommit(ctx: PanelContext, reveal: MessageOf<'revealCommitInGraph'>['payload']): Promise<void> {
  // A commit outside the loaded window: a search result, a parent, Reflog's
  // "Show in Graph". Resolve the hash first so an unknown/stale entry
  // produces a clean error instead of a git failure, then load the graph
  // down to it. One the graph doesn't list (dangling, filtered out) is
  // shown by its own history instead, as a pinned slice.
  // Share the log sequence guard, ticketed before the first await: a normal
  // getLog/refresh arriving while any of this is in flight supersedes the
  // pinned response.
  const pinnedSeq = ctx.sequences.log.issue();
  const [found, stashes] = await Promise.all([
    ctx.gitService.searchByHash(reveal.hash),
    ctx.gitService.stashList(),
  ]);
  if (!ctx.sequences.log.isCurrent(pinnedSeq)) return;
  if (!found) {
    ctx.post({ type: 'error', payload: { message: t('commitNotFound', reveal.hash) } });
    return;
  }
  // A stash isn't reachable from its own ancestry walk the way the graph
  // draws it, so pin from its base commit; insertStashRows then shows
  // the stash attached right above that base.
  const pinnedStash = stashes.find(s => s.hash === found.hash);
  const pinnedStart = pinnedStash?.parentHash ?? found.hash;
  let filters = ctx.graph.filters(ctx.graph.remoteFilter, ctx.graph.branchFilter);
  let window = await ctx.graph.windowWith(pinnedStart, filters);
  if (window === null && reveal.clearFilters && (filters.remote?.length || filters.branches?.length)) {
    filters = { remote: undefined, branches: undefined };
    window = await ctx.graph.windowWith(pinnedStart, filters);
  }
  if (!ctx.sequences.log.isCurrent(pinnedSeq)) return;
  if (window !== null) {
    const { remote, branches } = filters;
    const read = await ctx.graph.readLog(window, remote, branches, () => ctx.gitService.branches());
    if (!read.current) return;
    // The history may have changed since it was looked for.
    if (read.fetched.some(c => c.hash === found.hash)) {
      ctx.graph.limit = window;
      ctx.graph.remoteFilter = remote;
      ctx.graph.branchFilter = read.filter;
      ctx.post({
        type: 'logData',
        payload: {
          ...ctx.graph.windowedPayload(read.fetched, read.alongside, remote, read.filter, window),
          // Said even when there are none, so that the search bar drops those it had.
          remoteFilter: remote ?? [],
          branches: read.filter ?? [],
          reveal: { hash: found.hash, scrollOnly: reveal.scrollOnly },
        },
      });
      ctx.pipelines.onGraphShown();
      ctx.pullRequests.onGraphShown();
      return;
    }
  }
  const pinnedLimit = readInitialCommitCount();
  const pinnedOptions = { sortOrder: readGraphSortOrder() };
  const pinnedCommits = await ctx.gitService.logPinnedCommit(pinnedStart, pinnedLimit, pinnedOptions);
  if (!ctx.sequences.log.isCurrent(pinnedSeq)) return;
  const pinnedColorResolver = ctx.makeBranchColorResolver();
  const pinnedGraph = pinnedCommits.length > 0
    ? buildFullGraph(pinnedCommits, pinnedColorResolver)
    : emptyGraph();
  ctx.graph.answered();
  ctx.post({
    type: 'logData',
    payload: {
      commits: pinnedCommits,
      hasMore: false,
      // Keep the normal graph's window size, not the slice's: Clear
      // reloads with this limit, so history the user had loaded with
      // "Load more" comes back instead of resetting to the default.
      currentLimit: ctx.graph.limit || pinnedLimit,
      ...packGraph(pinnedGraph),
      slice: { hash: found.hash },
    },
  });
}

/** The graph view: loading the log, folding and filtering it, search, reflog, stats, repo switching. */
export const logHandlers = {
  webviewReady: (ctx) => {
    ctx.logs.reset();
    ctx.pipelines.onWebviewReady();
    ctx.pullRequests.onWebviewReady();
    ctx.worktreeChanges.setInView(true);
    ctx.postInitialSettings();
  },

  setView: (ctx, message) => {
    const { view } = message.payload;
    ctx.pipelines.setInView(view === 'pipelines');
    ctx.worktreeChanges.setInView(view === 'graph');
  },

  resendLog: async (ctx) => {
    ctx.logs.reset();
    await ctx.refreshAll();
  },

  getLog: async (ctx, message) => {
    const requestedLimit = message.payload.limit ?? readInitialCommitCount();
    ctx.graph.limit = requestedLimit;
    const { remote: effectiveFilter, branches: effectiveBranchFilter } = ctx.graph.filters(message.payload.remoteFilter, message.payload.branches);
    ctx.graph.unloaded = false;
    ctx.graph.restoreView();
    ctx.graph.remoteFilter = effectiveFilter;
    ctx.graph.branchFilter = effectiveBranchFilter;
    try {
      await showLog(ctx);
    } catch (err) {
      // The error that is reported for this message ends the loading.
      if (ctx.graph.unanswered) ctx.graph.answered();
      throw err;
    }
  },

  setSimplifyGraph: (ctx, message) => {
    ctx.graph.simplify = message.payload.enabled === true;
    ctx.graph.postFiltered();
  },

  setMergeCollapsed: (ctx, message) => {
    if (message.payload.collapsed) ctx.graph.collapsedMerges.add(message.payload.hash);
    else ctx.graph.collapsedMerges.delete(message.payload.hash);
    ctx.graph.postFiltered();
  },

  setAllMergesCollapsed: (ctx, message) => {
    ctx.graph.collapsedMerges = message.payload.collapsed && ctx.graph.rawLog
      ? expandableMerges(ctx.graph.rawLog.commits)
      : new Set();
    ctx.graph.postFiltered();
  },

  revealHidden: (ctx, message) => {
    ctx.graph.unhide(message.payload.hash);
    ctx.graph.postFiltered();
  },

  setPinnedBranches: async (ctx, message) => {
    await panelStorage.savePinnedBranches(ctx.repoPath, message.payload.branches);
    // The panel may have moved to another repository while it was saved.
    ctx.graph.postFiltered();
  },

  revealCommitInGraph: async (ctx, message) => {
    try {
      await revealCommit(ctx, message.payload);
    } finally {
      // It replaced a log the webview waits for, and brought none itself.
      if (ctx.graph.unanswered) await showLog(ctx).catch((err: unknown) => reportFailedLog(ctx, err));
    }
  },

  getBranches: async (ctx) => {
    // Follow the repository's own bisect state so a bisect started or
    // reset in a terminal shows/clears the banner like a UI-driven one.
    const repoToken = ctx.repoToken;
    const [branchData, bisect] = await Promise.all([
      fetchBranchData(ctx.gitService),
      readBisectState(ctx.gitService),
    ]);
    // A repo switch during the read already posted the new repo's refs. A
    // queued modal or reveal still shows: the webview asks for branches only
    // when it mounts, so this is its one chance.
    if (ctx.repoToken === repoToken) {
      ctx.post({ type: 'branchData', payload: shownRefs(branchData) });
      ctx.post({ type: 'bisectState', payload: { state: bisect } });
      ctx.pipelines.onRefs(branchData, true);
      ctx.pullRequests.onRefs(branchData, true);
      ctx.remoteTags.onWebviewReady();
      ctx.remoteTags.onRefs(branchData);
      await ctx.worktreeChanges.onWorktrees(branchData.worktrees);
    }
    ctx.processPendingModal();
    ctx.processPendingReveal();
  },

  getRepoList: async (ctx, message) => {
    // Only a manual refresh rescans the workspace. The webview's request on
    // mount gets the scan the panel already started (or its cached result).
    await ctx.repos.send(message.payload?.rescan === true);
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
    const stats = await ctx.gitService.stats(message.payload.period).catch((err: unknown) => {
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
    const repo = ctx.repos.known.find(r => samePath(r.path, newPath));
    if (!repo) {
      throw new Error(`Repo not in discovered list: ${newPath}`);
    }
    // The discovered spelling, so the repo list's active entry matches it.
    await ctx.switchRepo(repo.path);
  },

  setUiPref: (ctx, message) => {
    ctx.saveUiPrefs(message.payload);
  },
} satisfies MessageHandlers;
