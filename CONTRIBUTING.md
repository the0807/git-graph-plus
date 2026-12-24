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
- **Scope**: staging, committing and inline blame are intentionally left to the built-in Source Control of VS Code or Orca. Git Graph Plus focuses on everything else.

## Development setup

Requirements: Node.js (the CI uses Node 24), Git, and VS Code or [Orca](https://github.com/stablyai/orca) 1.4.318 or later. The root and the webview have separate `package.json` files.

```bash
npm install && cd webview-ui && npm install && cd ..
npm run build    # build the extension (esbuild) and the webview (vite)
npm run dev      # watch both
```

### VS Code

Press `F5` in VS Code to build both projects and launch an Extension Development Host with them (`.vscode/launch.json`).

### Orca

The same code also builds a plugin for Orca, into `dist-orca/`:

```bash
npm run build:orca
orca plugin dev watch dist-orca    # load it into Orca and print its logs, until Ctrl-C
```

The first time, Orca lists what the plugin may do and asks you to approve it. While it is loaded, run `npm run build:orca` again after a change and Orca reloads the plugin. To keep it loaded without the logs, use `orca plugin dev load dist-orca` instead, and `orca plugin dev unload dist-orca` to remove it. `orca plugin logs local.git-graph-plus` prints its recent log lines.

The plugin is a layer around the extension's code: `orca/worker/vscode/` stands in for the `vscode` module and has only what the shared code uses. When code in `src/` starts using another VS Code API, `npm run typecheck:orca` fails until it is added there.

### Architecture

The extension has two processes: the extension host in `src/` and a Svelte 5 webview in `webview-ui/`. [`CLAUDE.md`](CLAUDE.md) describes the architecture; the message protocol between the two is in [`.claude/rules/messaging.md`](.claude/rules/messaging.md) and the refresh model in [`.claude/rules/refresh-model.md`](.claude/rules/refresh-model.md).

## Checks

Run these before opening a pull request. CI runs the same checks.

```bash
npm run lint                      # eslint, both projects
npm run typecheck                 # extension type check
npm --prefix webview-ui run check # webview type check (svelte-check)
npm run typecheck:orca            # Orca plugin type check
npm run build:orca && npm run check:orca    # Orca plugin build and its limits
npm test                          # vitest: backend, webview and the Orca plugin
```

Backend tests run against the real `git` CLI. The Git Flow integration tests are skipped when [`git-flow-next`](https://git-flow.sh) is not installed.

## Guidelines

- **Cross-platform**: code must work on Windows, WSL, macOS and Linux. Use the helpers in `src/utils/path.ts` for paths.
- **`src/git/` must not import `vscode`**: it is tested directly against git. VS Code-specific code lives in `extension.ts`, `panels/` or a bridge module.
- **Both apps**: a change to shared code has to work in VS Code and in Orca. What the two do differently, such as opening a file or a terminal, goes through `hostActions()` (`src/host/host-actions.ts`).
- **Follow existing patterns**: reuse the project's mechanisms for messaging, state, modals and errors instead of adding a parallel one. Search for an existing helper before writing a new one.
- **Types**: no `any`. Prefer precise types such as unions and typed keys.
- **Tests**: a bug fix comes with a regression test that fails without the fix, and new logic comes with unit tests.
- **Files**: no symlinks, executables, archives, or TTF and OTF fonts in what the Orca plugin ships (`dist-orca/`). Orca's plugin directory refuses a release that has one.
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
