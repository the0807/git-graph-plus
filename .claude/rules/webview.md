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
- **Clean up listeners and timers** in the `$effect` / `onMount` cleanup.
- **Logic goes in `lib/`, not in components.** Algorithms and menu builders go in `lib/` as plain `.ts` with tests (see `lib/ref-menu.ts`); components wire state to markup.
- **Shared UI is a component.** A visual element used in several components (e.g. a ref badge) is one component, not CSS copied between them.
- **Style with VS Code theme variables** (`--vscode-*`) and check light and high-contrast themes, not just dark.
