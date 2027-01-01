# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Detailed rules live in `.claude/rules/`. `code-quality.md` and `i18n.md` always apply; the others load when you work on the files their `paths` cover (extension host, messaging, refresh model, webview, design, motion, tests).

## Project Overview

Git Graph Plus is a VS Code extension that provides a full-featured Git GUI: commit graph, branch/tag/stash/worktree management, diff viewer, interactive rebase, bisect, stats, and more. It has a **two-process architecture**: a Node.js extension host (`src/`, bundled by esbuild to `dist/extension.js`) and a Svelte 5 webview (`webview-ui/`, bundled by Vite to `webview-ui/dist/`). The same code also builds a plugin for [Orca](https://github.com/stablyai/orca) (`orca/`, built to `dist-orca/`).

Staging, committing and inline blame are intentionally left to VS Code's built-in Source Control; Git Graph+ focuses on everything else.

## Commands

```bash
# Install (root and webview have separate package.json / lockfiles)
npm install && cd webview-ui && npm install && cd ..

npm run build              # build:extension (esbuild) + build:webview (vite)
npm run dev                # watch both
npm run lint               # eslint, both projects; only what changed (all: npm run lint -- --no-cache)
npm run typecheck          # tsc --noEmit on the extension
cd webview-ui && npm run check   # svelte-check on the webview

npm test                   # vitest run, both projects (backend + webview)
npx vitest run --project backend
npx vitest run --project webview
npx vitest run src/git/__tests__/git-service.test.ts   # single file
npx vitest run -t "name of test"                       # single test by name

npm run package            # vsce package -> .vsix

npm run build:orca         # Orca plugin -> dist-orca/
npm run check:orca         # its size limits, files, listing images and entry point
npm run release:orca       # make (not push) the commit its release tag would point to
npm run typecheck:orca     # worker, graph tab, sidebar panel and vscode compatibility layer
npx vitest run --project orca --project orca-sidebar
```

CI (`.github/workflows/ci.yml`) has two jobs: `check` (lint, the type checks, build, package, and the Orca plugin's build and check) and `test`, which runs vitest on Ubuntu (with coverage, the webview's tests in a job of their own), Windows (in three parts, each a job) and macOS (left out while the repository variable `SKIP_MACOS_CI` is `true`, for when GitHub has no macOS runner, and always for a fork's PR, whose run doesn't see the variable). It installs `git-flow-next` first: without it the Git Flow integration tests auto-skip. Releases are published by `release.yml`, after it has run all of CI again, when a `release/X.Y.Z` tag on `main` is pushed (the `deploy` skill drives this). The `vX.Y.Z` tag is made there: `orca/release.mjs` puts just the built Orca plugin (with the README and license) in a commit on top of the released one, on no branch, and [Orca's directory](https://orca.dev/plugins/add) lists that tag. Never make or move a `v` tag by hand.

Branches: day-to-day work and all PRs go to `develop`. `main` holds released code only and moves at release time by fast-forwarding to `develop`. `retarget-pr.yml` moves a PR opened against `main` to `develop` (see `CONTRIBUTING.md`).

## Architecture

### Extension host (`src/`)

- **`extension.ts`**: activation (`onStartupFinished`, no-op without a repo). Registers commands, sidebar tree views (`views/`), and tracks the "active repo". It follows VS Code's built-in git extension (selected SCM repo, active editor) and calls `switchToRepo`; `MainPanel.onRepoChange` keeps the panel and sidebar in sync. It also resolves `git.path` (`setGitBinaryPath`) and injects the built-in git's env (`setExtraEnv`) into GitService.
- **`git/git-service.ts`**: the central hub. It keeps running git and the input checks, and delegates the rest to one module per area, each given the same `GitHost` (`git-host.ts`): the refs, remotes and stashes the modules share in `git-refs.ts`, the working tree in `git-status.ts`, history in `git-log.ts`, diffs in `git-diff.ts` (of several commits in `multi-commit-diff.ts`), branches/tags/merge/rebase in `git-branches.ts`, cherry-pick/revert/amend/reset in `git-commits.ts`, remotes in `git-remotes.ts`, the tags that differ from a remote's in `tag-sync.ts`, pushing in `git-push.ts`, stashes in `git-stash.ts`, the merge/rebase/... in progress in `git-operation.ts`, interactive rebase in `interactive-rebase.ts`, undoing the last action in `git-undo.ts`, the branches to clean up in `branch-cleanup.ts`, searching all history in `history-search.ts`, a file's history in `file-history.ts`, and worktrees, Git Flow, LFS, bisect, signatures, reflog, objects at refs, the external difftool, the commit-graph file, conflict prediction and user identity in their own modules. A new git feature goes in the module for its area, not in GitService. Reads that callers running at the same time ask for share one git run (`shared-reads.ts`). A ref or path checked against reading as an option goes through `assertPlainArg` (`git/arg-safety.ts`). Every git command goes through its `exec`, and every file the git modules read in the gitdir or working tree through the same `RepoHost` (`repo-host.ts`), so a repository need not be on this machine: don't import `fs` or `path` there. Which host that is comes from `currentRepoHost()` (`current-host.ts`): the local one in VS Code, and in Orca the one of the running tab. `samePath` and `pathKey` follow its path rules. The local host (`local-repo-host.ts`) runs `runGit` (`git-process.ts`): `spawn(getGitBinaryPath(), ...)` with explicit argv (never a shell). Network ops (fetch/pull/push) go through `execWithAuthRetry`, which uses a 10-minute timeout and, on an auth failure, asks the injected auth handler (`services/vscode-git-bridge.ts`) to drive VS Code's credential prompt before retrying once.
- **`git/git-parser.ts`** parses raw git output, **`git/diff-parser.ts`** that of diffs; **`git/git-graph-builder.ts`** assigns rails/lines for the graph; **`git/patch-builder.ts`** builds reverse-change and export patches; **`git/git-error-formatter.ts`** turns stderr into user-facing messages.
- **`panels/MainPanel.ts`**: the WebviewPanel host and message router. Each webview message goes through `message-dispatch.ts` to a handler in `panels/handlers/` (see `.claude/rules/messaging.md`). The rest it only wires together: the log and view state (`graph-log.ts`), refreshes (`panel-refresh.ts`), the conflict UI (`conflict-view.ts`), failed messages (`operation-error.ts`), the repository list (`panel-repos.ts`), commit links (`panel-link-rules.ts`), what outlives a panel (`panel-storage.ts`) and the page (`panel-html.ts`).
- **`pipelines/`**: CI runs, jobs and logs of GitHub and GitLab (`github.ts`, `gitlab.ts`, over `http.ts` or the user's `glab` in `cli.ts`), without `vscode`. `credentials.ts` finds a login; it stays in memory, goes only to the remote's own host, and never into a log, an error or the webview. When to ask again is decided in `schedule.ts`; `panels/panel-pipelines.ts` runs it for a panel. What a GitHub job waits for is read from the workflow file its run used (`github-workflow.ts`, `workflow-file.ts` with the `yaml` package, `job-graph.ts`), and left out unless every job fits the file: no line is better than a wrong one. Pull requests of branches (`pull-requests.ts`, `panels/panel-pull-requests.ts`) use the same logins.
- **`host/host-actions.ts`**: what each editor does its own way (open a file, a diff or a worktree, run something in a terminal, pick a folder). Shared code goes through `hostActions()`, set once at startup; `runInTerminal`, `pickFolder` and `preview` are null where the editor has none, and the caller offers something else (`host/offer-command.ts`).
- **`services/file-watcher.ts`**: drives graph/sidebar refreshes (see `.claude/rules/refresh-model.md`). `createRepoWatcher()` (`repo-watcher.ts`) gives it for a local repository, and `RepoPoller` for one on a server, which looks for changes every 5 seconds while in view.

### Webview (`webview-ui/src/`)

- Svelte 5 with runes. Shared state lives in `lib/stores/*.svelte.ts` (rune-based modules, not classic Svelte stores).
- `App.svelte` is the root; it routes between the Graph, Pipelines, Reflog and Stats views. The host's messages are applied in `lib/utils/app-messages.svelte.ts`, the stores' own in `lib/store-messages.ts`.
- The graph is drawn in SVG (`components/graph/`, lines in `GraphLines.svelte`), and a run's jobs as HTML cards with SVG lines measured from them (`components/pipelines/PipelineDiagram.svelte`, `lib/pipeline-layout.ts`, `lib/pipeline-lines.ts`); diffs use Shiki (`lib/utils/highlighter.ts`, with its languages, theme and tokens in `highlighter-languages.ts`, `highlighter-theme.ts` and `highlight-tokens.ts`).
- Styles several components share are in `styles/`: `tokens.css` (the sizes, colors, corners and shadows every view is built from), `shared.css` (also in Orca's sidebar panel), `modal.css` for the modals and `global.css` for the page.
- `lib/vscode-api.ts` wraps `acquireVsCodeApi()` for typed `postMessage`. A request that waits for a reply (matched by `requestId`) goes through `lib/utils/host-request.ts`.

### Orca plugin (`orca/`)

- **`worker/`** runs the extension host's code in Orca's Node worker. `main.ts` registers the open command and serves the graph tab; a `GraphSession` (`session.ts`) is the `WebviewPanel` that `MainPanel` gets. The tab opens for a small view file (`view-file.ts`) that names the opened folder and its repository, and only for a workspace open in Orca: a repository, a folder inside one, or a folder that holds some (`workspace-repo.ts`). Each tab has its own session (`sessions.ts`), and what the shared code reads through `vscode` belongs to the tab it runs for (`vscode/scope.ts`, an `AsyncLocalStorage`): keep state per tab there, not in a module variable. Orca doesn't say when a tab closes, so a session ends once its tab stops checking in. Before a sidebar command the worker asks the graph tabs whether they are there (`Sessions.endClosedTabs`), or what it sends a closed one would be lost. Orca's docs say a request's `signal` aborts when its panel closes; in 1.4.318 it doesn't.
- **`worker/vscode/`** stands in for the `vscode` module, in the Orca bundle and its type check only. It has just what the shared code uses: when code in `src/` starts using another VS Code API, `npm run typecheck:orca` fails until it is added there (or the code avoids it).
- **SSH workspaces** (`worker/ssh/`): the plugin runs on this computer and reaches the server with the system's `ssh`. `shell-repo-host.ts` is the `RepoHost`, over up to four `sh` processes (`shell-pool.ts`), one command at a time each; it takes only POSIX `sh` and basic tools, as a server can be Alpine or macOS. A command that was running when the connection dropped is never run again. Orca doesn't say how to reach a server, so the user picks its ssh alias once in the sidebar panel (`servers.ts`). A paired Orca server that Orca didn't set up over SSH (host id `runtime:<Orca's id>`) is reached the same way, through a command the user gives there instead: it only has to start a shell. `worker/workspaces.ts` finds the workspaces, through Orca's CLI (`orca-cli.ts`) when `workspace.list` lacks one. Name a folder with its host (`place.ts`): the same path can be on two machines. Code outside a tab's scope runs in `runOnHost` (`server-problem.ts`' `onPlace` connects first).
- **WSL workspaces** (`worker/wsl/`): the plugin runs on Windows and reaches the distribution with `wsl.exe -d <distribution> --exec sh`, over the same shell pool and `RepoHost` as SSH. The host id is `wsl:<distribution>`, which is also Orca's id of the server it runs there, so nothing is asked and the CLI isn't needed for a listed one; a local workspace at `\\wsl.localhost\...` is taken for one too (`placeOnThisComputer`). `wsl.exe` writes its errors to stdout. Texts about WSL don't say "server". Tests stand a local `sh` in for it; `GGP_TEST_WSL=<distribution>` on Windows runs `real-wsl.test.ts` with the real one.
- **Testing SSH**: `node orca/worker/__tests__/ssh/server/start.mjs` starts two Docker servers and prints an ssh config; with it in `GGP_SSH_CONFIG`, the `orca` project also runs on them. `GGP_TEST_HOST=ssh npx vitest run --project backend src/git/__tests__/integration` runs git's integration tests through a remote shell on this machine.
- **What only a page can do** (ask, copy, open a link, save a file) the worker asks of it: `PanelScope.runTask` sends a `gg.task`, `frame/tasks.ts` does it and answers. Orca allows the last three only right after a click, so a refused one is offered as a button.
- **`graph-tabs.ts`** is `MainPanel`'s `PanelHost`: it finds the graph tab of a repository, or opens one. What that tab is to show waits in `panels/panel-requests.ts` until its webview is ready.
- **`sidebar/`** is the sidebar panel, a small Svelte page that draws rows. The rows come from the shared tree views (`src/views/`), which `worker/sidebar-rows.ts` flattens; `worker/repo-sidebar.ts` runs them and their commands for one repository. Its buttons and menus are generated from `package.json`'s `menus` (`menus.mjs`), which knows only the `when` forms used there and fails the build on another. A row is named by what it stands for (`stash:<hash>`), and a command reads the list again before it acts.
- **The listing** in Orca's directory (author, cover, screenshots) is `listing.mjs`, with images from `assets/listing/`; `check-images.mjs` holds Orca's rules for them. `release-tree.mjs` refuses a release with files the directory doesn't take.
- **Settings** come from `package.json`: `settings-manifest.mjs` turns each one into Orca's form at build time, and `worker/settings.ts` keeps their values. Orca has no list or object type, so those are JSON text (`JSON_SETTINGS`); a value that can't be used is reported and the default applies.
- **Auto fetch** (`worker/auto-fetch.ts`): what VS Code's `git.autofetch` does there. Its settings are the plugin's own (`own-settings.json`), not in `package.json`. With them the plugin has the 64 settings Orca takes at most, so newer ones are left at their default there (`LEFT_OUT` in `settings-manifest.mjs`).
- **Watching** (`vscode/folder-watch.ts`): Linux has no recursive `fs.watch`, so it takes one watch per folder, up to 4,096. Beyond that, or where watching fails, `folder-poll.ts` compares file states instead.
- **The view** (`webview-ui/src/lib/view-memory.ts`): Orca unloads the graph tab whenever another tab is shown, so the open view, the selected commit and the scroll position go into the webview's `setState`, which `frame/main.ts` keeps with Orca (since 1.4.324). VS Code brings them back after a window reload.
- **`frame/`** is the graph tab, and what it shares with the sidebar panel (`worker-session.ts`, `page.ts`, `overlay.ts`, `tasks.ts`): it gives the unchanged webview its `acquireVsCodeApi()`, and maps `--vscode-*` colors to Orca's (`theme.ts`; a test fails when the webview uses a new variable without a fallback). The tab tells the worker which theme it has (`gg.theme`). Orca offers no file icon theme, so the build packs one (`file-icons.mjs`) and the tab fills it in.
- **`worker/protocol.ts`** is what the two send each other. Orca drops a post over its size or rate limit without an error, so messages are cut into numbered chunks (`channel.ts`, `receiver.ts`), and a gap or a worker restart makes the tab open a new session (`connection.ts`). Only view requests (`worker/view-messages.ts`) are sent again after that; an action without its `gg.done` is reported as interrupted, so a new message type counts as an action until it is listed there. Orca keeps the tabs of other workspaces running: a hidden tab waits until it is shown, so it can't take the worker from the one in view.
- The worker ends on an unhandled rejection: handle every promise.
