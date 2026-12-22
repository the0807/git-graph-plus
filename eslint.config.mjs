import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'dist/**', 'coverage/**', 'test-repo/**', 'docs/**',
      '.vscode-test/**', '.claude/**', '.superpowers/**', '_workspace/**',
      'webview-ui/dist/**', 'dist-orca/**', '**/node_modules/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs.recommended,
  {
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
    rules: {
      // TypeScript already reports undefined names (and knows DOM/lib types
      // such as IdleRequestCallback that the globals list does not).
      'no-undef': 'off',
      // `_`-prefixed names mark deliberately unused params/destructured slots.
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
      }],
    },
  },
  // Extension host and Orca worker (Node).
  {
    files: ['src/**/*.ts', 'orca/worker/**/*.ts', 'orca/*.mjs', '*.mjs', '*.mts'],
    languageOptions: { globals: globals.node },
  },
  // Extension host: type-aware promise checks. A bare call to an async method
  // (e.g. `this.refreshAll()`) would hide its rejection, which ends an Orca worker.
  {
    files: ['src/**/*.ts', 'orca/**/*.ts'],
    // conformance.ts is types only, under a tsconfig of its own.
    ignores: ['**/__tests__/**', '**/*.test.ts', 'orca/worker/vscode/conformance.ts'],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', { checkThenables: true }],
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  // Webview, and Orca's graph tab and sidebar panel (browser).
  {
    files: ['webview-ui/**/*.{ts,js,svelte}', 'orca/{frame,sidebar}/**/*.{ts,svelte}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['{webview-ui,orca}/**/*.svelte', '{webview-ui,orca}/**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      // Every {@html} renders an i18n string whose params t() HTML-escapes, or
      // diff lines that are Shiki output / escapeHtml'd. Review new ones by hand.
      'svelte/no-at-html-tags': 'off',
      // Svelte 5 handles unkeyed {#each} fine, and a wrong key (a duplicate)
      // throws at runtime, so keys are added where identity matters, not everywhere.
      'svelte/require-each-key': 'off',
      // Flags plain Map/Set used as local scratch values inside functions and
      // $derived, which are intentionally non-reactive.
      'svelte/prefer-svelte-reactivity': 'off',
      // {' '} is how a space survives at a block edge; allow it when commented.
      'svelte/no-useless-mustaches': ['error', { ignoreIncludesComment: true }],
    },
  },
  // Tests reach into private members and build partial mocks.
  {
    files: ['**/__tests__/**', '**/*.test.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
);
