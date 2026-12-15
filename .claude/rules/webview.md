---
paths:
  - "webview-ui/**"
---

# Webview

- **Snapshot `$state` before posting it.** Svelte 5 `$state` values are reactive proxies. Passing one directly to `postMessage` throws `DataCloneError` and fails silently. Snapshot it first (`$state.snapshot(...)` or a spread).
- **Logic goes in `lib/`, not in components.** Algorithms and menu builders go in `lib/` as plain `.ts` with tests (see `lib/ref-menu.ts`); components wire state to markup.
- **Shared UI is a component.** A visual element used in several components (e.g. a ref badge) is one component, not CSS copied between them.
- **Style with VS Code theme variables** (`--vscode-*`) and check light and high-contrast themes, not just dark.
