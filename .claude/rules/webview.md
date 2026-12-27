---
paths:
  - "webview-ui/**"
---

# Webview

- **Post through `getVsCodeApi()`** (`lib/vscode-api.ts`), never a raw `acquireVsCodeApi()`. Svelte 5 `$state` values are reactive proxies, and a proxy passed to the host's `postMessage`/`setState` throws `DataCloneError` and fails silently; the wrapper snapshots every message and state for you.
- **Promises end in `.catch()`.** The webview has no floating-promise lint, so a promise nobody awaits (e.g. `requestDirtyState()`) ends in `.catch()` with a comment saying why dropping the failure is safe (see `lib/checkout-flow.ts`).
- **Modals go through `modalStore`** (`lib/stores/modals.svelte.ts`). A new modal gets a `{ show, ... }` field with `openXxx()` / `closeXxx()`, is added to `MODAL_KEYS` so `anyOpen` counts it (keyboard navigation is blocked while one is open), and is rendered only by `components/modals/ModalHost.svelte`, in the group under `host/` for its area. Don't mount a modal from another component with local `show` state: `anyOpen` won't see it.
- A modal's `ModalWarning`s go right above its `.form-actions`, both inside a
  `.modal-footer`, so they stay in view while a tall modal scrolls.
- **Never show old data as new.** After a switch (of the repository, by `repoChanged` with `what: 'repo'`, or of what is selected) the answer comes later: until then clear what is shown, or mark it as out of date.
- **Clean up listeners and timers** in the `$effect` / `onMount` cleanup.
- **Logic goes in `lib/`, not in components.** Algorithms and menu builders go in `lib/` as plain `.ts` with tests (see `lib/ref-menu.ts`); components wire state to markup.
- **Shared UI is a component.** A visual element used in several components (e.g. a ref badge) is one component, not CSS copied between them.
- **Sizes are in `rem`, not `px`** (10px at the default `editor.fontSize`), so that everything grows with the user's font size. Script takes its sizes from `lib/ui-scale.svelte.ts` (`scaled`, `scaledRow`, `rem`, and `unscaled` for a width the user dragged, which is kept as at the default size), and a width breakpoint is an `@container page`, as a media query doesn't grow. Only lines (borders, outlines, shadows) stay in `px`. `__tests__/design-tokens.test.ts` checks this, and that corners, grays and shadows are tokens.
- **Sizes, fills and shadows come from `styles/tokens.css`**: text (`--text-*`), heights (`--control-height`, `--toolbar-height`, `--list-header-height`), the edge of a view (`--gutter`), `--radius-*`, `--fill*`, `--accent*`, `--status-*`, `--shadow-popup`. What each is for is in `design.md`.
- **Looks that exist are classes in `styles/shared.css`**: `.icon-btn`, `.menu-surface` with `.menu-row` and `.menu-line`, `.card-surface`, `.underline-tabs`, `.segmented`, `.square-btn`, `.list-header`, `.count-pill`, `.empty-state`, `.spinner`, `.status-bar` (use `layout/StatusBar.svelte`) with `.banner-btn`. A component adds only what is its own, such as its place and width. Those of modals are in `styles/modal.css`: `.modal-list` with `.modal-list-row`, `.modal-pill`, `.modal-flag-badge`, `.danger-btn`.
- **Style with VS Code theme variables** (`--vscode-*`) and check light and high-contrast themes, not just dark.
