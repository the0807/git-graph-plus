---
paths:
  - "src/services/file-watcher*.ts"
  - "src/services/repo-*.ts"
  - "src/panels/MainPanel.ts"
  - "src/panels/panel-refresh.ts"
  - "src/extension.ts"
---

# Refresh model (no own auto-fetch in VS Code)

In VS Code, Git Graph+ has no fetch timer of its own: `git.autofetch` does that. Orca has nothing like it, so the plugin has one (`orca/worker/auto-fetch.ts`), which only fetches and leaves the refresh to the watcher. `git/network-turns.ts` keeps it apart from the user's own fetch, pull and push. Graph/sidebar updates come from `services/file-watcher.ts`, which watches the gitdir (`HEAD`, `index`, `MERGE_HEAD`, `REBASE_HEAD`), the common dir (`refs/**`, `packed-refs`, `reftable/tables.list`, `config`, `worktrees/*/{HEAD,gitdir,locked}`, `worktrees/*/reftable/tables.list`) and the working tree. So an external fetch (e.g. VS Code's `git.autofetch`) shows up only when it actually moves a ref. Key details:

- Two watchers exist: one in `extension.ts` that only refreshes the sidebar (`refsOnly`: no working tree, index or built-in git status, since the sidebar shows refs alone), and one per `MainPanel` that refreshes the graph. Both are gated by `gitGraphPlus.autoRefresh`. After a full refresh the panel hands the refs it read to the sidebar (`onSidebarRefresh` -> `Sidebar.showPanelData`), so the sidebar doesn't re-run the same git calls.
- `file-watcher-helpers.ts` resolves the real gitdir/commondir for linked worktrees (`.git` is a file there) and classifies changes as `refs | status | operation | unknown`. A `status` or `operation` change triggers a log-only partial refresh (the uncommitted row: only that row is posted, as `uncommittedRow`, when it stays on screen); `refs`/`unknown` trigger a full refresh.
- Events are debounced, with a short cooldown after each refresh (values in `file-watcher.ts`). `MainPanel.refreshAll` (`panel-refresh.ts`) calls `repoWatcher.suppress()` so the filesystem churn from the panel's own git operations does not cause a second refresh: for the window, ref and unknown changes are dropped (the refresh reads the refs after the operation wrote them), while working-tree, index and operation-state changes are held and delivered once afterwards. A refresh the watcher itself started (`refreshAll(scope, { fromWatcher: true })`) does not suppress, since the change it saw (an external fetch) may still be going on. Do not widen the watch globs carelessly: watching `worktrees/**` once caused a refresh loop from the panel's own `git status`.
- A checkout of a local branch shows before its refresh: `GraphLog.showCheckout` moves HEAD in the loaded log (`git/move-head.ts`) and posts `headMoved`. What it can't tell from that log (uncommitted changes, a detached HEAD, a pull) waits for the refresh.
- A repository on a server (Orca only) has no watcher: `repo-poller.ts` compares digests of the refs, the operation files and `git status` every few seconds, only while its tab is in view. After `suppress()` it looks at once and takes the refs it finds as known. Whatever else it is to notice goes in `readRepoState`.
- **Other worktrees are looked at, not watched** (`panels/panel-worktree-changes.ts`): each can hold a `node_modules` of its own. Their uncommitted changes are read every 5 seconds while the graph is in view, one worktree after another, with a longer break after a slow read, and on each refresh. New rows reach the graph with `worktreeRows`, new counts with `uncommittedRow`. The details panel keeps the files and diffs it shows until the user asks for the new ones.
