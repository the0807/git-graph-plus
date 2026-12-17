---
paths:
  - "src/**"
  - "package.json"
  - "package.nls*.json"
---

# Extension host

- **`src/git/` must not import `vscode`.** It is unit/integration-tested against the real git CLI. Anything VS Code-aware lives in `extension.ts`, `panels/`, `services/`, or a bridge (`services/vscode-git-bridge.ts`) and is injected (`setGitBinaryPath`, `setExtraEnv`, auth retry handler).
- **Treat webview input as untrusted.** A ref, path, URL or config value from a message is validated before it reaches git, so a value starting with `-` can't become an option: a git module checks a ref or path with the `assertSafeRef` / `assertSafePath` / `assertSafeArgPath` its `GitHost` (`git/git-host.ts`) gives it, which rest on `assertPlainArg` (`git/arg-safety.ts`); a remote URL is checked in `git-remotes.ts` and a config value in `git-user-config.ts`; and a path the panel uses itself goes through `assertSafeArgPath` (`utils/path-validation.ts`).
- **No floating promises.** Every promise is awaited, returned, or handed to `runInBackground()` (`utils/background.ts`), which logs its failure. The type-aware lint rules `no-floating-promises` / `no-misused-promises` enforce this in `src/`.
- **Clean up subscriptions.** Every VS Code subscription (commands, watchers, event listeners) goes into a `disposables` list that is disposed with its owner.
- **Paths and the git binary.** Compare and normalize paths with `utils/path.ts` (`samePath`), never with `===` on raw strings, and run git through `getGitBinaryPath()` so `git.path` (portable or MSYS2 git) is honored.
- **Log internal failures with `logWarning()`** (`utils/log.ts`), which writes to the "Git Graph+" output channel; never `console.*`, which users never see. In GitService, `this.warn()` also tells the panel, which shows one localized "may be incomplete" message, never the raw text.
- **Turn a caught error into user text with `errorMessageOf()`** (`utils/error-message.ts`), never `err.message` directly: a GitError's raw message is the full "git xxx failed (exit N): ..." text.
- **Guard rapid async with `utils/sequence-guard.ts`**: `issue()` a ticket before a request and apply the result only if `isCurrent()` after the await, so a late older response (rapid clicks across commits/files) can't overwrite a newer one.
- **Settings** live under `gitGraphPlus.*`, are declared in `package.json` `contributes.configuration` (grouped by category, descriptions in `package.nls*.json`), and are read through `utils/config.ts`. If the webview needs a setting, add it to `WEBVIEW_SETTINGS` (`panels/webview-settings.ts`), which MainPanel posts on open and on change.
