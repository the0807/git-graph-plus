---
paths:
  - "src/**"
  - "package.json"
  - "package.nls*.json"
---

# Extension host

- **`src/git/` must not import `vscode`.** It is unit/integration-tested against the real git CLI. Anything VS Code-aware lives in `extension.ts`, `panels/`, or a bridge (`vscode-git-bridge.ts`) and is injected (`setGitBinaryPath`, `setExtraEnv`, auth retry handler).
- **Treat webview input as untrusted.** A ref, path, URL or config value from a message is validated before it reaches git, so a value starting with `-` can't become an option: a GitService method that takes one checks it with its private `assertSafeRef` / `assertSafePath` / `assertSafeRemoteUrl` / `assertSafeConfigValue`, and a path the panel uses itself goes through `assertSafeArgPath` (`utils/path-validation.ts`).
- **Log internal failures with `logWarning()`** (`utils/log.ts`), which writes to the "Git Graph+" output channel; never `console.*`, which users never see. In GitService, `this.warn()` also tells the panel, which shows one localized "may be incomplete" message, never the raw text.
- **Turn a caught error into user text with `errorMessageOf()`** (`utils/error-message.ts`), never `err.message` directly: a GitError's raw message is the full "git xxx failed (exit N): ..." text.
- **Guard rapid async with `utils/sequence-guard.ts`**: `issue()` a ticket before a request and apply the result only if `isCurrent()` after the await, so a late older response (rapid clicks across commits/files) can't overwrite a newer one.
- **Settings** live under `gitGraphPlus.*`, are declared in `package.json` `contributes.configuration` (grouped by category, descriptions in `package.nls*.json`), and are read through `utils/config.ts`. If the webview needs a setting, add it to `WEBVIEW_SETTINGS` (`panels/webview-settings.ts`), which MainPanel posts on open and on change.
