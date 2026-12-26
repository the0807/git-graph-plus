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
  supported languages (see `i18n.md`), and show errors in a consistent,
  cleaned-up form rather than raw tool output.
- **Handle failure explicitly.** Don't swallow errors silently unless failure
  is truly expected; then say why in a comment. Async results that can arrive
  out of order must be guarded against staleness.
  No promise is left floating: a bare call like `this.refreshAll()` hides its
  rejection. How each side handles one is in `extension-host.md` and
  `webview.md`.
- **Leave the code clean.** Delete unused components, strings, branches and
  parameters instead of leaving them behind. Comments explain why
  (constraints, issue numbers, non-obvious behavior), not what the code
  already says.
- **Test what you change.** A bug fix comes with a regression test that fails
  without the fix. New logic comes with unit tests. Run the related tests,
  plus lint and type checks, before calling it done.
  When a bug comes from a pattern, search for the same pattern elsewhere
  and fix every copy, not just the one reported.
- **Cross-platform.** Code must work on Windows, WSL, macOS and Linux, in both
  apps. With WSL the app runs on Windows and the repository is in the distro:
  VS Code runs the extension host inside the distro, but Orca runs the plugin
  on Windows, so the repository is on another machine for it.
- **Both apps.** VS Code is the reference: design and build a feature for it,
  and make it work in Orca in the same change. Shared code (`src/`,
  `webview-ui/`) goes through `hostActions()` for what the two do differently,
  and through `RepoHost` for files and git, since an Orca repository can be on
  a server. Where Orca can't do something, offer the closest alternative and
  list the difference in the READMEs. A change to shared code also passes
  `npm run typecheck:orca` and the `orca` and `orca-sidebar` tests; a new
  webview message is covered in `orca/worker/__tests__/action-cases.ts`.
- **Any git host, any remote.** Don't assume GitHub or GitLab, nor a remote
  called `origin`. What depends on the host goes through `detectForge()`
  (`src/git/commit-link-rules.ts`), with something sensible for an unknown
  one. An action on a remote lets the user pick it when there are several, as
  the Push modal does; the preselected or automatic one is what git's or
  our config names (the current branch's remote for an action on it:
  `branchStore.currentRemote`), else `mainRemote()`
  (`src/git/upstream-ref.ts`).
- **Assume a large repo.** Code on the commit list must scale to 100k+
  commits: batch git calls instead of one per commit, and avoid quadratic
  loops over commits or refs.
- **Clean up what you start.** Subscriptions, listeners and timers are
  released when their owner goes away (how: `extension-host.md`,
  `webview.md`).
- **Keep a change on topic.** A fix or feature doesn't carry unrelated
  refactors; note them separately instead.
- **Ask before adding a dependency.** Prefer a small local helper; every
  package grows the bundle and the supply chain.
