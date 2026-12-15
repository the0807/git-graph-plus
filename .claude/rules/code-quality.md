# Code quality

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
  When a function reports an outcome in its return value instead of throwing
  (e.g. `pushCurrentBranch()` -> `{ pushed: false, reason: 'no-remote' }`),
  every caller handles each outcome; put a repeated follow-up flow in one
  helper rather than re-implementing it per call site.
- **Treat user-facing text as product.** Localize every message in all
  supported languages, keeping git terms (commit, branch, merge, rebase, ...)
  untranslated (see `i18n.md`), and show errors in a consistent, cleaned-up
  form rather than raw tool output.
- **Handle failure explicitly.** Don't swallow errors silently unless failure
  is truly expected; then say why in a comment. Async results that can arrive
  out of order must be guarded against staleness.
  Every promise is awaited, returned, or handed to `runInBackground()`
  (`utils/background.ts`), which logs its failure; a bare call like
  `this.refreshAll()` hides its rejection. In `src/` the type-aware lint rules
  `no-floating-promises` / `no-misused-promises` enforce this.
- **Remove dead code.** Delete unused components, strings, branches and
  parameters instead of leaving them behind.
- **Name and comment for the reader.** Use names that say what something is
  for. Comments explain why (constraints, issue numbers, non-obvious
  behavior), not what the code already says.
- **Test what you change.** A bug fix comes with a regression test that fails
  without the fix. New logic comes with unit tests. Run the related tests,
  plus lint and type checks, before calling it done.
- **Cross-platform.** Code must work on Windows, macOS and Linux (paths via
  `utils/path.ts` / `samePath`, `git.path` for portable/MSYS2 git).
- **Assume a large repo.** Code on the commit list must scale to 100k+
  commits: batch git calls instead of one per commit, and avoid quadratic
  loops over commits or refs.
- **Clean up what you start.** VS Code subscriptions go into a
  `disposables` list; webview listeners and timers are removed in the
  `$effect` / `onMount` cleanup.
- **Keep a change on topic.** A fix or feature doesn't carry unrelated
  refactors; note them separately instead.
- **Ask before adding a dependency.** Prefer a small local helper; every
  package grows the bundle and the supply chain.
