---
paths:
  - "**/__tests__/**"
  - "**/*.test.ts"
  - "vitest.config.mts"
---

# Tests

Vitest with two projects in `vitest.config.mts`:
- `backend`: `src/**/*.test.ts`, node env, runs against the **real `git` CLI**. Integration tests in `src/git/__tests__/integration/` create temp repos via `helpers.ts` and use the longer timeout set in `vitest.config.mts`. vscode-bound modules are tested with a vscode mock.
  A test that runs real git imports `helpers.ts` (`runGit`, `createTempRepo`) instead of its own exec wrapper: it pins the git binary to an absolute path, since spawning a bare `git` costs ~80ms per call on macOS inside vitest.
- `webview`: `webview-ui/src/**/*.test.ts`, happy-dom env, setup in `webview-ui/src/__tests__/setup.ts`.

Coverage leaves out VS Code-bound wiring, the graph components and Shiki code; the list and the reason for each entry are in `vitest.config.mts`.

## Writing tests

- **One test file per source module**, named after it. When a module's tests grow too large, split them by topic (`git-service.log.test.ts`), never into catch-all files like `*.extra` / `*.edge`; edge cases go in the function's own `describe`. A test for another module goes in that module's file.
- **Search before adding.** Look for a test that already covers the behavior and extend it instead of writing a second one.
- **Exercise the real code.** Don't re-implement the logic inside the test, or write to private state and read it back: such a test passes whatever the code does.
- **Shared helpers:** GitService unit tests take `mockExec` / `branch` from `git-service.helpers.ts`; real repos come from `integration/helpers.ts`.
- **Keep integration files balanced.** Vitest runs files in parallel, so an integration file that dominates the run's wall time is split by topic.
