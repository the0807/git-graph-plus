---
paths:
  - "**/__tests__/**"
  - "**/*.test.ts"
  - "vitest.config.mts"
---

# Tests

Vitest with two projects in `vitest.config.mts`:
- `backend`: `src/**/*.test.ts`, node env, runs against the **real `git` CLI**. Integration tests in `src/git/__tests__/integration/` create temp repos via `helpers.ts` and use a 30 s timeout. vscode-bound modules are tested with a vscode mock.
- `webview`: `webview-ui/src/**/*.test.ts`, happy-dom env, setup in `webview-ui/src/__tests__/setup.ts`.

Coverage excludes `extension.ts`, `panels/**`, `message-bus.ts`, `vscode-git-bridge.ts`, and canvas/Shiki code (see the comments in `vitest.config.mts`).
