---
paths:
  - "**/__tests__/**"
  - "**/*.test.ts"
  - "vitest.config.mts"
---

# Tests

Vitest with two projects in `vitest.config.mts`:
- `backend`: `src/**/*.test.ts`, node env, runs against the **real `git` CLI**. Integration tests in `src/git/__tests__/integration/` create temp repos via `helpers.ts` and use the longer timeout set in `vitest.config.mts`. vscode-bound modules are tested with a vscode mock.
  A test that runs real git imports `helpers.ts` (`runGit`, `createTempRepo`) instead of its own exec wrapper: it pins the git binary to an absolute path, since spawning a bare `git` costs ~80ms per call on macOS inside vitest (Apple's `/usr/bin/git` launcher, another ~9ms, is skipped by the PATH that `vitest.config.mts` sets). Make repos with `createTempRepo` / `initRepo`, not `git init`: they write the files themselves, in a tenth of the time.
  git's only global config there is `integration/test.gitconfig`, which turns off the cleanup check git starts after every commit.
- `webview`: `webview-ui/src/**/*.test.ts`, happy-dom env, setup in `webview-ui/src/__tests__/setup.ts`.

Coverage leaves out VS Code-bound wiring, the graph components and Shiki code; the list and the reason for each entry are in `vitest.config.mts`.

## Writing tests

- **One test file per source module**, named after it. When a module's tests grow too large, split them by topic (`git-service.log.test.ts`), never into catch-all files like `*.extra` / `*.edge`; edge cases go in the function's own `describe`. A test for another module goes in that module's file.
  What every component of a kind shares is the exception: it is checked once, in one table for all of them. A new modal gets a row in `components/modals/__tests__/every-modal.test.ts` (cancel, Enter on a destructive action) and in the `Record<ModalKey, ...>` of `stores/__tests__/modals.test.ts`, not its own copy of those tests.
- **Search before adding.** Look for a test that already covers the behavior and extend it instead of writing a second one. A regression test for a bug can be a case added to an existing test.
- **One test per behavior, not per value.** Inputs that differ only in value go in one test, as a list with the expected results (`toEqual` on the whole list, or a loop whose `expect` takes the input as its message, so a failure names it). Use `it.each` only when each case needs its own setup (a render, a repo).
- **Test a rule where it lives.** A check that a lower layer already makes (a store, a pure function, a shared component) isn't repeated for every caller: one test that the caller is wired to it is enough. Don't add a test that only checks that fixed text is drawn.
- **Never drop these to save tests:** operations that can lose work (push, reset, delete, rebase, stash), what is refused as unsafe input, and regressions of real bugs.
- **Exercise the real code.** Don't re-implement the logic inside the test, or write to private state and read it back: such a test passes whatever the code does.
- **Tests run on Windows and macOS too** (CI). Compare a real path from git after `path.resolve` (git prints `/` on Windows), build a `file://` URL with `pathToFileURL`, and skip a case only where the platform can't have it (`it.skipIf`, saying why).
- **Shared helpers:** GitService unit tests take `mockExec` / `branch` from `git-service.helpers.ts`; real repos come from `integration/helpers.ts`. A component whose tests are split by topic (`CommitGraph.menu.test.ts`) keeps what they share in `<Component>.helpers.ts` next to them.
- **Keep integration files balanced.** Vitest runs files in parallel, so an integration file that dominates the run's wall time is split by topic. The slowest start first, and CI's Windows jobs share them by time (`src/__tests__/test-sequencer.ts`): a file that is slow for its size, or outside the folders it knows, gets a line there.
