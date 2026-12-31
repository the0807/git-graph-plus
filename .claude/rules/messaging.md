---
paths:
  - "src/utils/message-bus.ts"
  - "src/utils/modal-defaults.ts"
  - "src/git/types.ts"
  - "src/panels/**"
  - "webview-ui/src/App.svelte"
  - "webview-ui/src/lib/store-messages.ts"
  - "webview-ui/src/lib/utils/app-messages.svelte.ts"
  - "webview-ui/src/lib/vscode-api.ts"
  - "webview-ui/src/lib/types.ts"
  - "webview-ui/src/lib/utils/host-request.ts"
  - "webview-ui/src/lib/stores/**"
---

# Extension <-> webview messaging

- **`utils/message-bus.ts`** is the typed protocol. `WebviewMessage` (webview -> extension) and `ExtensionMessage` (extension -> webview) are discriminated unions, type-checked on both sides (`MainPanel.post`, the webview's `postMessage` and its `MessageEvent<ExtensionMessage>` listeners).
- **Adding a message** means updating `message-bus.ts`, a handler in `panels/handlers/`, and the webview handler (`lib/store-messages.ts` for a store's data, `lib/utils/app-messages.svelte.ts` for the app's view state, or the relevant component).
- **Routing**: `dispatchMessage` (`panels/message-dispatch.ts`) hands each `WebviewMessage` to a handler in `panels/handlers/` (one module per area; `handlers/index.ts` builds the table). Handlers get a `PanelContext`, an explicit `Pick` of the MainPanel members they may use, call GitService and post results back. `MESSAGE_HANDLERS` must cover every message type (`satisfies Required<...>`), so a message without a handler does not compile. After a mutating op a handler usually posts `operationComplete` and calls `refreshAll()`.
- **A log travels packed** (`utils/log-transfer.ts`): `MainPanel.post` turns it into columns with only the commits the webview doesn't have, and the app's own listener (`AppMessages`) unpacks it. Both ends keep the last list, so every log goes through these two, also one that isn't shown; another listener gets a `SentMessage` and can't read the commits. A list that got lost is asked for again (`resendLog`).
- **Payload types** come from `git/types.ts` and `utils/modal-defaults.ts`, which the webview imports directly, so they must not import `vscode`. A type both sides need is defined once in such a vscode-free module and imported by the webview. Never copy it with a "Mirrors ..." comment: copies drift.
