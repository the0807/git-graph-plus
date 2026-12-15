# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Git Graph Plus is a VS Code extension that provides a full-featured Git GUI: commit graph, branch/tag/stash/worktree management, diff viewer, interactive rebase, bisect, stats, and more. It has a **two-process architecture**: a Node.js extension host (`src/`, bundled by esbuild to `dist/extension.js`) and a Svelte 5 webview (`webview-ui/`, bundled by Vite to `webview-ui/dist/`).

Staging, committing and inline blame are intentionally left to VS Code's built-in Source Control; Git Graph+ focuses on everything else.

## Commands

```bash
# Install (root and webview have separate package.json / lockfiles)
npm install && cd webview-ui && npm install && cd ..

npm run build              # build:extension (esbuild) + build:webview (vite)
npm run dev                # watch both
npm run lint               # eslint, both projects
npm run typecheck          # tsc --noEmit on the extension
cd webview-ui && npm run check   # svelte-check on the webview

npm test                   # vitest run, both projects (backend + webview)
npx vitest run --project backend
npx vitest run --project webview
npx vitest run src/git/__tests__/git-service.test.ts   # single file
npx vitest run -t "name of test"                       # single test by name

npm run package            # vsce package -> .vsix
```

CI (`.github/workflows/ci.yml`) runs lint, both type checks, and `vitest run --coverage`. It installs `git-flow` first: without it the Git Flow integration tests auto-skip. Releases are published by `release.yml` when a `v*` tag on `main` is pushed (the `deploy` skill drives this).

Branches: day-to-day work and all PRs go to `develop`. `main` holds released code only and moves at release time by fast-forwarding to `develop`. `retarget-pr.yml` moves a PR opened against `main` to `develop` (see `CONTRIBUTING.md`).

## Architecture

### Extension host (`src/`)

- **`extension.ts`**: activation (`onStartupFinished`, no-op without a repo). Registers commands, sidebar tree views (`views/`), and tracks the "active repo". It follows VS Code's built-in git extension (selected SCM repo, active editor) and calls `switchToRepo`; `MainPanel.onRepoChange` keeps the panel and sidebar in sync. It also resolves `git.path` (`setGitBinaryPath`) and injects the built-in git's env (`setExtraEnv`) into GitService.
- **`git/git-service.ts`**: the central hub (~3.4k lines). Every git command goes through it via `spawn(getGitBinaryPath(), ...)` with explicit argv (never a shell). Network ops (fetch/pull/push) go through `execWithAuthRetry`, which uses a 10-minute timeout and, on an auth failure, asks the injected auth handler (`vscode-git-bridge.ts`) to drive VS Code's credential prompt before retrying once.
- **`git/git-parser.ts`** parses raw git output; **`git/git-graph-builder.ts`** assigns rails/lines for the graph; **`git/patch-builder.ts`** builds reverse-change and export patches; **`git/git-error-formatter.ts`** turns stderr into user-facing messages.
- **`panels/MainPanel.ts`**: the WebviewPanel host and message router. `handleMessage` dispatches each `WebviewMessage` to a handler in `panels/handlers/` (one module per area: log, details, branches, rebase, remotes, workspace, app). Handlers get a `PanelContext`, an explicit `Pick` of the MainPanel members they may use, call GitService and post results back. `MESSAGE_HANDLERS` must cover every message type (`satisfies Required<...>`), so a message without a handler does not compile. After a mutating op it usually posts `operationComplete` and calls `refreshAll()`.
- **`utils/message-bus.ts`**: the typed protocol. `WebviewMessage` (webview -> extension) and `ExtensionMessage` (extension -> webview) are discriminated unions, type-checked on both sides (`MainPanel.post`, the webview's `postMessage` and its `MessageEvent<ExtensionMessage>` listeners). Adding a message means updating this file, a handler in `panels/handlers/`, and the webview handler (`App.svelte`'s `handleMessage` or the relevant component). Payload types come from `git/types.ts` and `utils/modal-defaults.ts`, which the webview imports directly, so they must not import `vscode`.

### Refresh model (no own auto-fetch)

Git Graph+ has no fetch timer of its own. Graph/sidebar updates come from `services/file-watcher.ts`, which watches the gitdir (`HEAD`, `index`, `MERGE_HEAD`, `REBASE_HEAD`), the common dir (`refs/**`, `packed-refs`, `config`, `worktrees/*/{HEAD,gitdir,locked}`) and the working tree. So an external fetch (e.g. VS Code's `git.autofetch`) shows up only when it actually moves a ref. Key details:

- Two watchers exist: one in `extension.ts` that only refreshes the sidebar, and one per `MainPanel` that refreshes the graph. Both are gated by `gitGraphPlus.autoRefresh`.
- `file-watcher-helpers.ts` resolves the real gitdir/commondir for linked worktrees (`.git` is a file there) and classifies changes as `refs | status | operation | unknown`. A `status` change triggers a log-only partial refresh (the uncommitted row); `refs`/`unknown` trigger a full refresh.
- Events are debounced (500 ms) with a 1 s cooldown. `MainPanel.refreshAll` calls `fileWatcher.suppress()` so the filesystem churn from the panel's own git operations does not cause a second refresh. Do not widen the watch globs carelessly: watching `worktrees/**` once caused a refresh loop from the panel's own `git status`.

### Webview (`webview-ui/src/`)

- Svelte 5 with runes. Shared state lives in `lib/stores/*.svelte.ts` (rune-based modules, not classic Svelte stores).
- `App.svelte` is the root and the main `message` listener; it routes between the Graph, Reflog and Stats views.
- The graph is canvas-rendered (`components/graph/`); diffs use Shiki (`lib/utils/highlighter.ts`).
- `lib/vscode-api.ts` wraps `acquireVsCodeApi()` for typed `postMessage`. A request that waits for a reply (matched by `requestId`) goes through `lib/utils/host-request.ts`.

> Svelte 5 `$state` values are reactive proxies. Passing one directly to `postMessage` throws `DataCloneError` and fails silently. Snapshot it first (`$state.snapshot(...)` or a spread).

### Internationalization

Three places, each in English, Korean and Simplified Chinese:
- `package.nls*.json`: strings in `package.json` (`%command.open%`, setting descriptions).
- `l10n/bundle.l10n*.json`: extension-host strings via `vscode.l10n.t()`.
- `webview-ui/src/lib/i18n/{en,ko,zh}.ts`: webview strings.

Git terms (commit, merge, rebase, push, pull, fetch, ...) are intentionally left untranslated.

## Conventions

- **`src/git/` must not import `vscode`.** It is unit/integration-tested against the real git CLI. Anything VS Code-aware lives in `extension.ts`, `panels/`, or a bridge (`vscode-git-bridge.ts`) and is injected (`setGitBinaryPath`, `setExtraEnv`, auth retry handler).
- **Guard rapid async with `utils/sequence-guard.ts`**: `issue()` a ticket before a request and apply the result only if `isCurrent()` after the await, so a late older response (rapid clicks across commits/files) can't overwrite a newer one.
- **Settings** live under `gitGraphPlus.*`, are declared in `package.json` `contributes.configuration` (grouped by category, descriptions in `package.nls*.json`), and are read through `utils/config.ts`. If the webview needs a setting, MainPanel posts it on change in its `onDidChangeConfiguration` handler.
- **Cross-platform**: code must work on Windows, macOS and Linux (paths via `utils/path.ts` / `samePath`, `git.path` for portable/MSYS2 git).
- Design notes for larger features are in `docs/` (written in Korean).

### Code quality

- **Reuse before writing.** Search the codebase for an existing helper before
  adding one. When the same logic, list or check is needed twice, extract it
  and keep a single source of truth. Two copies drift apart and turn into bugs.
- **Keep files focused.** Large components and services are for wiring only.
  Put new logic in its own small module (pure functions or a small class) next
  to related code, where it can be unit-tested. Don't add to a file that is
  already oversized.
- **Follow the existing patterns.** Reuse the project's established mechanism
  for state, messaging, modals and errors instead of adding a parallel one. A
  second mechanism tends to miss guarantees the first one gives (e.g. "is any
  modal open").
- **Let the type system catch mistakes.** No implicit or explicit `any`.
  Prefer precise types (unions, typed keys) over `string`, and model mutually
  exclusive state as one discriminated union rather than several flags.
  Avoid casts that hide a real mismatch.
- **Treat user-facing text as product.** Localize every message in all
  supported languages, keeping git terms (commit, branch, merge, rebase, ...)
  untranslated as described under Internationalization, and show errors in a
  consistent, cleaned-up form rather than raw tool output.
- **Handle failure explicitly.** Don't swallow errors silently unless failure
  is truly expected; then say why in a comment. Async results that can arrive
  out of order must be guarded against staleness.
- **Remove dead code.** Delete unused components, strings, branches and
  parameters instead of leaving them behind.
- **Name and comment for the reader.** Use names that say what something is
  for. Comments explain why (constraints, issue numbers, non-obvious
  behavior), not what the code already says.
- **Test what you change.** A bug fix comes with a regression test that fails
  without the fix. New logic comes with unit tests. Run the related tests,
  plus lint and type checks, before calling it done.

## Tests

Vitest with two projects in `vitest.config.mts`:
- `backend`: `src/**/*.test.ts`, node env, runs against the **real `git` CLI**. Integration tests in `src/git/__tests__/integration/` create temp repos via `helpers.ts` and use a 30 s timeout. vscode-bound modules are tested with a vscode mock.
- `webview`: `webview-ui/src/**/*.test.ts`, happy-dom env, setup in `webview-ui/src/__tests__/setup.ts`.

Coverage excludes `extension.ts`, `panels/**`, `message-bus.ts`, `vscode-git-bridge.ts`, and canvas/Shiki code (see the comments in `vitest.config.mts`).
