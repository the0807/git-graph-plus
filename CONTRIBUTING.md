# Contributing to Git Graph Plus

Thanks for your interest in improving Git Graph Plus! Bug reports, feature ideas and pull requests are all welcome.

## Branches

| Branch | Purpose |
| --- | --- |
| `develop` | Integration branch. **All pull requests target `develop`.** |
| `main` | Released code only. It moves forward when a new version is published. |

Branch off `develop` and open your pull request against `develop`. A pull request opened against `main` is retargeted to `develop` automatically.

```bash
git clone https://github.com/<your-fork>/git-graph-plus.git
cd git-graph-plus
git checkout develop
git checkout -b fix/short-description
```

## Before you start

- **Bugs and features**: please open an issue first (templates are provided in English and Korean), or comment on an existing one, so we can agree on the approach before you write code.
- **Check open pull requests** so you don't duplicate work in progress.
- **Scope**: staging, committing and inline blame are intentionally left to VS Code's built-in Source Control. Git Graph Plus focuses on everything else.

## Development setup

Requirements: Node.js (the CI uses Node 24), Git, and VS Code. The root and the webview have separate `package.json` files.

```bash
npm install && cd webview-ui && npm install && cd ..
npm run build    # build the extension (esbuild) and the webview (vite)
npm run dev      # watch both
```

Press `F5` in VS Code to build both projects and launch an Extension Development Host with them (`.vscode/launch.json`).

The extension has two processes: the extension host in `src/` and a Svelte 5 webview in `webview-ui/`. [`CLAUDE.md`](CLAUDE.md) describes the architecture; the message protocol between the two is in [`.claude/rules/messaging.md`](.claude/rules/messaging.md) and the refresh model in [`.claude/rules/refresh-model.md`](.claude/rules/refresh-model.md).

## Checks

Run these before opening a pull request. CI runs the same checks.

```bash
npm run lint                      # eslint, both projects
npm run typecheck                 # extension type check
cd webview-ui && npm run check    # webview type check (svelte-check)
npm test                          # vitest, backend + webview
```

Backend tests run against the real `git` CLI. The Git Flow integration tests are skipped when `git-flow` is not installed.

## Guidelines

- **Cross-platform**: code must work on Windows, macOS and Linux. Use the helpers in `src/utils/path.ts` for paths.
- **`src/git/` must not import `vscode`**: it is tested directly against git. VS Code-specific code lives in `extension.ts`, `panels/` or a bridge module.
- **Follow existing patterns**: reuse the project's mechanisms for messaging, state, modals and errors instead of adding a parallel one. Search for an existing helper before writing a new one.
- **Types**: no `any`. Prefer precise types such as unions and typed keys.
- **Tests**: a bug fix comes with a regression test that fails without the fix, and new logic comes with unit tests.
- **Localization**: every user-facing string is localized in English, Korean and Simplified Chinese:
  - `package.nls*.json` for strings in `package.json`
  - `l10n/bundle.l10n*.json` for extension-host strings (`t()` from `src/utils/l10n.ts`)
  - `webview-ui/src/lib/i18n/{en,ko,zh}.ts` for webview strings

  Git terms (commit, merge, rebase, push, pull, fetch, stash, ...) stay untranslated; plain nouns such as branch, tag and remote are translated. If you can't write one of the languages, add the English text there and mention it in the pull request.

## Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/) style prefixes, optionally with a scope:

```
feat(graph): show tags on collapsed rows
fix: keep the selected commit after a refresh (#123)
```

Common prefixes: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`, `ci`. Reference an issue as `(#N)` at the end of the subject.

## Pull requests

1. Keep a pull request focused on one change.
2. Fill in the pull request template. The English one opens by default; for Korean, add `?template=korean.md` to the compare URL.
3. For UI changes, attach before/after screenshots and check both dark and light themes.
4. Make sure CI passes.

Pull requests are squash-merged into `develop` and ship with the next release.

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE).
