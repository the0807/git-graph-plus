// vitest setup for the webview project. Runs before every webview test file.
//
// The webview production code calls `acquireVsCodeApi()` — a global injected
// by the VS Code webview host. In a jsdom/happy-dom test environment that
// global doesn't exist, so any module that imports `vscode-api.ts` (most of
// the modals do) blows up at module-eval time. We install a recording stub
// so tests can both render those components and inspect the messages they
// send back to the extension.

interface PostedMessage { data: unknown; }
declare global {
  var __postedMessages: PostedMessage[];
  function acquireVsCodeApi(): { postMessage(msg: unknown): void; getState(): unknown; setState(s: unknown): void };
}

globalThis.__postedMessages = [];

// Like the real host, the stub structured-clones what it is given, so a
// Svelte $state proxy that slips through throws DataCloneError here too
// instead of passing in tests and failing silently in VS Code.
(globalThis as unknown as { acquireVsCodeApi: () => unknown }).acquireVsCodeApi = () => ({
  postMessage(msg: unknown) {
    globalThis.__postedMessages.push({ data: structuredClone(msg) });
  },
  getState() { return undefined; },
  setState(s: unknown) { structuredClone(s); },
});

// happy-dom does not implement the Web Animations API. Svelte 5's compiled
// transition runtime calls element.animate() unconditionally on mount/destroy
// of any element inside an {#if} block, which surfaces as "Unhandled Errors"
// in CI (Node 22) even when all test assertions pass. The errors are benign
// in a test environment — we only need a no-op stub that returns an object
// with the bits Svelte reads (cancel, finished, onfinish).
if (typeof Element !== 'undefined' && typeof Element.prototype.animate !== 'function') {
  (Element.prototype as unknown as { animate: () => unknown }).animate = function () {
    return {
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      reverse() {},
      addEventListener() {},
      removeEventListener() {},
      finished: Promise.resolve(),
      onfinish: null,
      oncancel: null,
      currentTime: 0,
      playbackRate: 1,
    };
  };
}

// Each test gets a fresh outbox so assertions don't see leftovers from a
// previous file's setup. Use `globalThis` rather than module-scope so the
// helper survives the cross-file boundary vitest puts between tests.
// The stores are module singletons shared by every test in a file, so each
// test starts from their defaults instead of resetting fields by hand.
import { afterEach, beforeEach, vi } from 'vitest';
import { uiPrefs } from '../lib/stores/uiPrefs.svelte';
import { uiStore } from '../lib/stores/ui.svelte';
import { branchStore } from '../lib/stores/branches.svelte';
import { flowStore } from '../lib/stores/flow.svelte';
import { commitStore } from '../lib/stores/commits.svelte';
import { modalStore } from '../lib/stores/modals.svelte';
import { defaultsStore } from '../lib/stores/defaults.svelte';
import { fileHistoryStore } from '../lib/stores/file-history.svelte';
import { fileIconStore } from '../lib/stores/fileIcons.svelte';
import { dateFormatStore } from '../lib/stores/date-format.svelte';
import { signatureStore } from '../lib/stores/signatures.svelte';
import { avatarStore } from '../lib/stores/avatars.svelte';
import { commitLinkRulesStore } from '../lib/stores/commit-link-rules.svelte';
import { graphColorsStore } from '../lib/stores/graph-colors.svelte';
import { syntaxStore } from '../lib/stores/syntax.svelte';
import { graphViewStore } from '../lib/stores/graph-view';
import { rowFlashStore } from '../lib/stores/row-effects.svelte';
import { statsStore } from '../lib/stores/stats.svelte';
import { pipelineStore } from '../lib/stores/pipelines.svelte';
import { pullRequestStore } from '../lib/stores/pull-requests.svelte';
import { i18n } from '../lib/i18n/index.svelte';
import { setAbbrevLength } from '../lib/utils/hash-abbrev.svelte';
beforeEach(() => {
  globalThis.__postedMessages = [];
  uiPrefs.reset();
  uiStore.reset();
  branchStore.reset();
  flowStore.reset();
  commitStore.reset();
  graphViewStore.reset();
  rowFlashStore.reset();
  modalStore.closeAll();
  fileHistoryStore.close();
  defaultsStore.set(undefined);
  fileIconStore.set(null, 'dark');
  dateFormatStore.set({ type: 'absolute', pattern: '', locale: '' });
  // Their caches and pending batches outlive a test otherwise: a hash asked
  // for once is never asked for again, and a flush timer fires mid-next-test.
  signatureStore.clear();
  avatarStore.setMode('online');
  commitLinkRulesStore.set([]);
  graphColorsStore.set([]);
  syntaxStore.set(null, null);
  statsStore.clear();
  statsStore.period = 'all';
  pipelineStore.clear();
  pullRequestStore.clear();
  i18n.setLocale('en');
  setAbbrevLength(7);
});

// testing-library unmounts what a test rendered only when it finds a global
// `afterEach`, which vitest gives with `globals`, and this project runs without.
// Else every component a file renders stays mounted, keeps its listeners and
// effects, and answers to the next tests' messages and keys. Importing its
// `cleanup` here instead would load it, slowly, for the many files that render
// nothing.
(globalThis as unknown as { afterEach: typeof afterEach }).afterEach = afterEach;

// A spy on a store singleton or fake timers left by a test that failed
// before undoing them would carry into every later test of the file.
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

export {};
