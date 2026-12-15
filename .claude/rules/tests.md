---
paths:
  - "**/__tests__/**"
  - "**/*.test.ts"
  - "vitest.config.mts"
---

# Tests

Vitest with two projects in `vitest.config.mts`:
- `backend`: `src/**/*.test.ts`, node env, runs against the **real `git` CLI**. Integration tests in `src/git/__tests__/integration/` create temp repos via `helpers.ts` and use the longer timeout set in `vitest.config.mts`. vscode-bound modules are tested with a vscode mock.
- `webview`: `webview-ui/src/**/*.test.ts`, happy-dom env, setup in `webview-ui/src/__tests__/setup.ts`.

Coverage leaves out VS Code-bound wiring and canvas/Shiki code; the list and the reason for each entry are in `vitest.config.mts`.
