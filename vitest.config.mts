import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { menus } from './orca/sidebar/menus-plugin.mjs';
import { pathWithRealGit } from './src/__tests__/apple-git';
import { SlowestFirstSequencer } from './src/__tests__/test-sequencer';

// The code under test spawns git with process.env, so without this it reads the
// developer's own ~/.gitconfig and system config (pull.rebase, commit.gpgsign,
// aliases, ...). A test that needs a global config points GitService at its own
// file (setExtraEnv). '/dev/null' on Windows too, where git maps that name
// itself: it can't open os.devNull (`\\.\nul`).
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: fileURLToPath(new URL('./src/git/__tests__/integration/test.gitconfig', import.meta.url)),
  GIT_CONFIG_SYSTEM: '/dev/null',
  // Only there: on Windows the variable is `Path`, and this would add a second one.
  ...(process.platform === 'darwin' ? { PATH: pathWithRealGit() } : {}),
};

export default defineConfig({
  test: {
    sequence: { sequencer: SlowestFirstSequencer },
    // JUnit output drives Codecov Test Analytics (flaky detection, slow-test
    // ranking, failure history). `default` keeps the local console output.
    reporters: ['default', ['junit', { outputFile: 'test-results.xml' }]],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      include: ['src/**/*.ts', 'orca/**/*.{ts,svelte}', 'webview-ui/src/**/*.{ts,svelte}'],
      exclude: [
        '**/__tests__/**',
        '**/*.test.ts',
        'src/**/types.ts',
        // vscode-bound modules — covered by manual testing of the extension,
        // not unit/integration. Excluded so the % reflects testable code.
        // file-watcher.ts, git-content-provider.ts and the views/ tree
        // providers were brought under test with a vscode mock and are counted.
        // extension.ts and panels/MainPanel.ts now have representative smoke /
        // routing tests too (see their __tests__), but stay excluded from the
        // % : exhaustively covering the activation wiring and ~80 message cases
        // is low-value boilerplate, and counting them would make the metric
        // reflect host plumbing rather than testable logic. The handlers and
        // the rest of panels/ are logic with their own tests, so they count.
        'src/extension.ts',
        'src/panels/MainPanel.ts',
        // Only message-bus.ts is type-only; the other utils (buffer-stream,
        // sequence-guard, path-validation) have real logic + tests, so keep
        // them in the coverage report.
        'src/utils/message-bus.ts',
        'src/services/vscode-git-bridge.ts',
        // Webview entry + the SVG graph components + shiki-bound highlighter
        // are exercised manually in the running extension; not worth shimming
        // for unit tests.
        'webview-ui/src/main.ts',
        'webview-ui/src/components/graph/**',
        'webview-ui/src/lib/utils/highlighter.ts',
        'webview-ui/src/lib/utils/highlighter-languages.ts',
      ],
    },
    projects: [
      {
        // Backend: extension host code, runs against the real `git` CLI in
        // a node environment with no DOM shims.
        extends: true,
        test: {
          name: 'backend',
          include: ['src/**/*.test.ts'],
          setupFiles: process.env.GGP_TEST_HOST === 'ssh' ? ['orca/worker/__tests__/ssh/use-ssh-host.ts'] : [],
          environment: 'node',
          // Most files take milliseconds, less than the new process each would
          // get. Not the webview's vmThreads: Node crashed in one of some 30
          // runs with it, for 3 seconds less. Orca's stay in processes of their
          // own, as its worker does. So do these on Windows: threads that start
          // processes at the same time there can hand one's pipe to the other's
          // (libuv#1490, fixed in 1.53), and a git whose pipe a longer running
          // process holds never seems to end.
          pool: process.platform === 'win32' ? 'forks' : 'threads',
          // Integration tests spawn real git/git-flow/git-lfs processes and
          // can exceed the default 5s budget on slower runners (CI). Raise
          // both the test timeout and the per-hook timeout for setup/cleanup.
          testTimeout: 30_000,
          hookTimeout: 30_000,
          env: GIT_ENV,
        },
      },
      {
        // Orca plugin: the shared extension code on top of its vscode
        // compatibility layer, against the real `git` CLI like the backend.
        extends: true,
        resolve: {
          alias: { vscode: fileURLToPath(new URL('./orca/worker/vscode/index.ts', import.meta.url)) },
        },
        test: {
          name: 'orca',
          include: ['orca/**/*.test.ts'],
          exclude: ['orca/sidebar/**'],
          environment: 'node',
          testTimeout: 30_000,
          hookTimeout: 30_000,
          env: GIT_ENV,
        },
      },
      {
        // Orca's sidebar panel: Svelte like the webview, whose components it uses.
        extends: true,
        plugins: [svelte({ hot: false }), menus],
        resolve: {
          conditions: ['browser'],
          // The webview's components find another copy in webview-ui/node_modules.
          dedupe: ['svelte'],
        },
        test: {
          name: 'orca-sidebar',
          include: ['orca/sidebar/**/*.test.ts'],
          environment: 'happy-dom',
        },
      },
      {
        // Webview: Svelte 5 components and rune-based stores. happy-dom
        // gives us DOM + window + microtask scheduling that Svelte's
        // reactivity expects without paying jsdom's startup cost.
        extends: true,
        plugins: [svelte({ hot: false })],
        resolve: {
          conditions: ['browser'],
        },
        test: {
          name: 'webview',
          include: ['webview-ui/src/**/*.test.ts'],
          // The shared setup file does not match the include glob (no
          // `.test.ts` suffix), but we still need it loaded before each
          // test file — that's what setupFiles is for.
          setupFiles: ['webview-ui/src/__tests__/setup.ts'],
          environment: 'happy-dom',
          // Most of a file's time went to a new process and DOM. This isolates
          // files as well, each in its own VM context of a reused thread. Such
          // contexts leak memory, so a thread is replaced once it grows.
          pool: 'vmThreads',
          vmMemoryLimit: '1GB',
          // Each kind of pool starts as many workers as there are cores: after
          // the other projects, not beside them, or they slow each other down.
          sequence: { groupOrder: 1 },
          // The largest renders pass the default 5s on a busy machine.
          testTimeout: 15_000,
          // @testing-library/svelte ships rune-using helpers in `.svelte.js`
          // files inside node_modules; vite externalises those by default,
          // which strips them of svelte preprocessing. Inline so the svelte
          // plugin compiles them and `$state` resolves at runtime.
          server: { deps: { inline: [/@testing-library\/svelte/] } },
        },
      },
    ],
  },
});
