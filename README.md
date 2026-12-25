# Git Graph+

[![VS Code Marketplace](https://img.shields.io/badge/Install-VS%20Code%20Marketplace-007ACC?logo=data:image/svg%2bxml;base64,PHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTYiIHZpZXdCb3g9IjAgMCAxNiAxNiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiBmaWxsPSJ3aGl0ZSI+PHBhdGggZD0iTTE1LjQzNCAxLjcyODg3TDEyLjE0IDAuMTQ0ODc1QzEyLjAwMiAwLjA3ODg3NSAxMS44NTUgMC4wNDY4NzUgMTEuNzA5IDAuMDQ2ODc1QzExLjM1MyAwLjA0Njg3NSAxMS4xOCAwLjIxMTg3NSAxMS4xNTUgMC4yMjg4NzVDMTEuMDczIDAuMjcwODc1IDExLjAwNSAwLjMzNzg3NSAxMS4wMDQgMC4zMzg4NzVMNC42OTggNi4wODg4OEwxLjk1MSA0LjAwNDg4QzEuODMyIDMuOTEzODggMS42OSAzLjg2OTg3IDEuNTQ4IDMuODY5ODdDMS4zODcgMy44Njk4NyAxLjIyNiAzLjkyNzg4IDEuMSA0LjA0Mjg4TDAuMjE5IDQuODQzODdDMC4wNzQgNC45NzU4NyAwLjAwMSA1LjE1Njg4IDAuMDAxIDUuMzM2ODdDMC4wMDEgNS41MTY4NyAwLjA3MyA1LjY5Njg4IDAuMjE4IDUuODI4ODhMMi42IDguMDAwODhMMC4yMTcgMTAuMTcxOUMwLjA3MiAxMC4zMDM5IDAgMTAuNDgzOSAwIDEwLjY2MzlDMCAxMC44NDM5IDAuMDczIDExLjAyNDkgMC4yMTggMTEuMTU2OUwxLjA5OSAxMS45NTc5QzEuMjI2IDEyLjA3MjkgMS4zODYgMTIuMTMwOSAxLjU0NyAxMi4xMzA5QzEuNjg4IDEyLjEzMDkgMS44MyAxMi4wODU5IDEuOTUgMTEuOTk1OUw0LjY5NyA5LjkxMTg3TDExLjAwMyAxNS42NjE5QzExLjAwMyAxNS42NjE5IDExLjA3MiAxNS43Mjk5IDExLjE1NSAxNS43NzE5QzExLjE3OSAxNS43ODg5IDExLjM1MyAxNS45NTI5IDExLjcwOSAxNS45NTI5QzExLjg1NSAxNS45NTI5IDEyLjAwMyAxNS45MjA5IDEyLjE0MSAxNS44NTQ5TDE1LjQzNSAxNC4yNzA5QzE1Ljc4MSAxNC4xMDQ5IDE2LjAwMSAxMy43NTM5IDE2LjAwMSAxMy4zNjk5VjIuNjI4ODhDMTYuMDAxIDIuMjQ0ODcgMTUuNzgxIDEuODk0ODggMTUuNDM1IDEuNzI3ODdMMTUuNDM0IDEuNzI4ODdaTTcuMjE3IDcuOTk5ODhMMTIuMDAyIDQuMzY5ODdWMTEuNjI5OUw3LjIxNyA3Ljk5OTg4WiIvPjwvc3ZnPg==)](https://marketplace.visualstudio.com/items?itemName=the0807.git-graph-plus)
[![Open VSX](https://img.shields.io/badge/Install-Open%20VSX-a60ee5?logo=openvsx&logoColor=white)](https://open-vsx.org/extension/the0807/git-graph-plus)
[![Orca Plugins](https://img.shields.io/badge/Install-Orca%20Plugins-1D9A8A?logo=data:image/svg%2bxml;base64,PHN2ZyB3aWR0aD0iMzE4LjYwMjMzIiBoZWlnaHQ9IjIwMi42NjY2NyIgdmlld0JveD0iMCAwIDMxOC42MDIzMiAyMDIuNjY2NjciIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI%2BPGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoLTYuNjY2NjY2OSwtNzAuNjY2NjY5KSI%2BPHBhdGggc3R5bGU9ImZpbGw6I2ZmZmZmZiIgZD0ibSAxNzcuODEzMTEsMjQ4LjMzMzM0IGMgMjMuODIzMDQsLTQxLjI5NzkzIDQwLjU0MDQ1LC02Ni44NDYyNiA0OS41MTIwNywtNzUuNjY2NjcgNi44MTY4NSwtNi43MDE5NiAxMC4wNzM3MywtOC43Mzc0IDIwLjA3MjY1LC0xMi41NDQ3NSAzNC41NzgyMiwtMTMuMTY2NTUgNjEuMDQ2NzQsLTI2Ljc4NzMzIDcyLjM3MjIyLC0zNy4yNDI5NSA5LjYyOTI0LC04Ljg4OTY2IDkuMzQyODYsLTkuMDExNDIgLTIzLjQzNjcxLC05Ljk2NCAtMzUuNzE3NTYsLTEuMDM3OTYgLTQzLjcyOTg5LDAuNDIxMTkgLTYyLjE3NTQ2LDExLjMyMyAtMTYuNzIxMTgsOS44ODI2NSAtMzQuMjAxMDMsMzAuMTEyMjUgLTQyLjc0NzA0LDQ5LjQ3MTU3IC0yLjU3MzUzLDUuODI5ODUgLTE0LjgxMjk0LDQ0LjMwNTYgLTI3Ljk2Mzk5LDg3LjkwNzQ3IC0yLjg2MDM2LDkuNDgzNDMgLTMuMDI0NjYsMTEuNzE2MzMgLTAuODYyMTMsMTEuNzE2MzMgMC40NDM4MiwwIDcuMjk2NTksLTExLjI1IDE1LjIyODM5LC0yNSB6IG0gLTY1LjE0NjQ0LC04LjMyMjY3IEMgMTIwLDIzOS4zMzI2IDEzMC41LDIzNy41MDk3OSAxMzYsMjM1Ljk1OTk4IGMgNS41LC0xLjU0OTggMTIuMjUsLTMuMTM3ODMgMTUsLTMuNTI4OTUgMi43NSwtMC4zOTExMSA1LC0wLjk1NDg1IDUsLTEuMjUyNzUgMCwtMC4yOTc4OSAyLjE1MTM1LC03LjU4NDg3IDQuNzgwNzgsLTE2LjE5MzI4IDguNDkyMDksLTI3LjgwMjAxIDEyLjIxMzM0LC00MC40MTYyOSAyMS4xMzc0NywtNzEuNjUxNjYgNC44MTg5MSwtMTYuODY2NjcgMTEuMjM1MDIsLTM5LjE4NSAxNC4yNTgwMiwtNDkuNTk2MzAxIDUuMTI4MDMsLTE3LjY2MTAzIDUuNzQ3NjMsLTIzLjA3MDM3IDIuNjQyNTMsLTIzLjA3MDM3IC0xLjg0ODg3LDAgLTQuMDcwNDgsNi45MDgyOTMgLTE2LjcyMjQzLDUyLjAwMDAwMSAtMjEuNzg5NzUsNzcuNjU4OTYgLTIwLjgwODA2LDc0Ljc0MzkzIC0yNi44NDc5NCw3OS43MjI1MSAtNy41OTI1LDYuMjU4MzggLTI1LjAzOTE2LDE0LjgyNTI0IC0zNi4xMDg1NiwxNy43MzA0NCAtMTcuMDk0Nyw0LjQ4NjU2IC0zMy40MTA1OTksMy44NjcyNCAtNTMuMTE2NzY1LC0yLjAxNjIyIC0xOC41NjkyNDIsLTUuNTQ0MDMgLTIzLjE0MjY2MiwtNS44MDI4NCAtMzMuNjM5NzU0LC0xLjkwMzcgLTUuODc1NDI0LDIuMTgyNDIgLTkuODY0MTUyLDUuMDQzNjMgLTE2LjcxNjY4NCwxMS45OTEyNyAtNC45NSw1LjAxODcgLTkuMDAwMDAwMSwxMC4wMjg4NCAtOS4wMDAwMDAxLDExLjEzMzY0IDAsMS43NTE3NCA1LjkyNzY5MjEsMi4wMDI5OSA0Ni4zMzMzMzUxLDEuOTYzODMgMjUuNDgzMzM0LC0wLjAyNDcgNTIuMzMzMzM4LC0wLjU5OTY5IDU5LjY2NjY2OCwtMS4yNzc3NyB6IE0gMjUyLjY5NTEzLDEwNC42MzcwOCBjIDEyLjE4MjY3LC0zLjQ4NjUxIDE1Ljc3MzA0LC03Ljg5NTUwMyA5LjYzODIxLC0xMS44MzU3NzMgLTEwLjE5Mjk2LC02LjU0NjcyNiAtMzYuMTk4NDksLTEuNzczMDEgLTQxLjE5NDM2LDcuNTYxODYzIC0xLjI1NTYsMi4zNDYxIC0wLjk4Njk4LDMuMjAzNyAxLjY4MzUzLDUuMzc1IDIuNjk0NzEsMi4xOTA5OCA0LjU5OTkxLDIuNDc2OTEgMTIuNTM5MjgsMS44ODE4OSA1LjE0ODk5LC0wLjM4NTkgMTIuOTQ4OTksLTEuNzI4MjQgMTcuMzMzMzQsLTIuOTgyOTggeiIgLz48L2c%2BPC9zdmc%2B)](https://orca.dev/plugins/the0807/git-graph-plus)

[![CI](https://github.com/the0807/git-graph-plus/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/the0807/git-graph-plus/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/the0807/git-graph-plus/branch/develop/graph/badge.svg)](https://codecov.io/gh/the0807/git-graph-plus)

[![License](https://img.shields.io/badge/License-Apache%202.0-green.svg)](https://github.com/the0807/git-graph-plus/blob/19d3ff5000f47378e87fad33d87cb10727d98aaf/LICENSE)

[한국어](https://github.com/the0807/git-graph-plus/blob/19d3ff5000f47378e87fad33d87cb10727d98aaf/README.ko.md)

A modern, full-featured Git GUI for VS Code and [Orca](https://github.com/stablyai/orca). Visualize your commit history, manage branches, and perform advanced git operations - all without leaving your editor.

> Staging, committing, and inline blame use the built-in Source Control of VS Code or Orca. Git Graph+ focuses on everything else.

![Git Graph+](https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/main.gif)

---

## Highlights

- **Interactive Commit Graph** - Color-coded rails drawn rounded or angular, with a Simplify mode and collapsible merges to tame busy histories
- **Fast on Large Repositories** - Background commit-graph indexing (about 10x faster loading), auto-loading history as you scroll, and lazy signature checks
- **Full Git Workflow** - Branch, merge, rebase, cherry-pick, revert, reset, stash, worktree, tags, and remotes - including pushing only up to a selected commit
- **Drag to Rebase & Merge** - Drag one branch onto another to rebase or merge it - no commands needed
- **Interactive Rebase** - Keyboard-driven, drag-to-reorder editor with per-commit actions (pick, reword, edit, squash, fixup, drop), or classic `git rebase -i` in a terminal
- **Fixup, Squash & Amend Workflow** - Create `fixup!`/`squash!`/`amend!` commits from the graph, then fold them in with the interactive-rebase autosquash toggle
- **Conflict Prediction & Resolution** - See which files would conflict before you merge, rebase, cherry-pick, or revert, then resolve in VS Code's merge editor
- **Built-in Diff Viewer** - Highlighted with your own VS Code color theme, tree or list file view, reverse a file/hunk/lines, image diff (side-by-side, swipe, onion-skin), or hand off to your external diff tool
- **Readable Commit Messages** - Markdown rendering with a Plain toggle, inline Markdown in graph subjects, plus clickable issue/PR links auto-detected for GitHub, GitLab, Bitbucket, Azure DevOps, Gitea, Forgejo and Gitee
- **Make It Yours** - Rounded or angular graph lines, high-contrast and colorblind-friendly color schemes, online or locally generated avatars, relative or custom-format dates, branch colors by pattern, and English/Korean/Chinese UI
- **CI Pipelines** - GitHub Actions and GitLab CI status on each commit, with the jobs, steps and logs of every run, and rerun or cancel
- **Advanced Git Tooling** - Git Flow, Bisect, LFS file locks, Submodules, Statistics, and Reflog with dangling-commit recovery

---

## Features

### Commit Graph & History

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/simplify.gif" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/stats.png" width="49%" />
</p>

| Feature                 | Description                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Graph Visualization** | Interactive commit graph with color-coded branch rails and merge lines |
| **Simplify & Collapse Merges** | Simplify hides linear runs and keeps branch tips, merges, and fork points; fold any merge (click its dot or press ←/→) or all of them at once, with a `+N` badge for hidden commits |
| **Reflog Commits**      | Optionally show reflog-only commits (e.g. pre-rebase originals) in the graph, drawn with gray lines and dashed nodes |
| **Commit Ordering**     | Topological ordering like Fork for clear branch history                                                               |
| **Four Views**          | **Graph** for visual history, **Pipelines** for CI, **Reflog** for git reference log history, **Statistics** for analytics |
| **Commit Details**      | Click any commit to view metadata, signature, changed files, and full diffs in a resizable bottom panel, as tabs or side by side; hover a parent SHA for a preview card |
| **Markdown Messages**   | Commit messages containing Markdown render formatted in the details panel, with a Markdown/Plain toggle; graph subjects render inline Markdown too |
| **Commit Links**        | Issue, PR, and merge-request references in commit messages become clickable links - GitHub, GitLab, Bitbucket, Azure DevOps, Gitea, Forgejo and Gitee auto-detected from the remote, plus custom regex rules |
| **Commit Comparison**   | Select a base commit, then click another to compare - select multiple commits to toggle a combined changes panel, or compare any commit to your working tree |
| **Search**              | Find commits by message, author, hash, branch, or tag - with result highlighting and Enter / Shift+Enter navigation |
| **Jump to HEAD**        | A button beside the search box scrolls to the current HEAD commit (emphasized when off-screen); search also matches the `HEAD` keyword |
| **Keyboard Navigation** | Move the graph selection with arrow keys; Ctrl/Cmd jumps to the first parent or newest child, remembering the path back. Ctrl/Cmd+1/2/3/4 switch views, Ctrl/Cmd+F searches, Ctrl/Cmd+R refreshes |
| **Branch Filter**       | Show only commits reachable from the current branch or one or more selected ones, or filter by local/remote source                     |
| **Uncommitted Changes** | Shows pending uncommitted changes as a virtual node. Clicking it opens the VS Code SCM view for staging/committing. |
| **Push Status**         | Blue dot for local-only commits (not pushed), gray dot for remote-only commits (remote ahead)                         |

### Branch & Tag Management

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/interactively_rebase.gif" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/reset.png" width="49%" />
</p>

![Drag to Rebase & Merge](https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/drag_merge.gif)

| Feature                  | Description                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| **Branch Operations**    | Create, rename, delete, and checkout branches; checkout a commit in detached HEAD, or checkout and fast-forward a branch to its remote |
| **Branch Toolbar**       | Fork-style split button: create a branch (or worktree) seeded from the current branch, with **Lean Sync** (rebase the current branch onto the default branch), **Lean Finish** (merge it into the default branch) in repositories without a Git Flow setup, and a nested menu for Git Flow, GitHub Flow, or GitLab Flow |
| **Amend**                | Amend the last commit directly from the graph with a single click                                    |
| **Merge**                | Default (fast-forward when possible), `--no-ff`, and squash merge strategies, with optional push after and source branch deletion |
| **Rebase**               | Standard rebase and interactive rebase with drag-to-reorder UI                                        |
| **Interactive Rebase**   | Keyboard-driven visual UI with action dropdown (pick, reword, edit, squash, fixup, drop), drop warnings, and an autosquash toggle that folds `fixup!`/`squash!`/`amend!` commits into their targets - start it from a branch, a multi-commit selection, or the root commit. An optional classic mode runs `git rebase -i` in an integrated terminal (`gitGraphPlus.interactiveRebase.mode`) |
| **Drag to Rebase/Merge** | Drag one branch onto another in the graph to rebase it onto, or merge it into, the target             |
| **Squash Commits**       | Select multiple consecutive commits in the graph and squash them into one                             |
| **Fixup / Squash / Amend Commit** | Commit staged changes as a `fixup!` or `squash!` of any commit straight from its context menu, or an `amend!` that also replaces its message (staged changes optional), ready for autosquash |
| **Cherry-pick & Revert** | Apply or undo specific commits (one or several selected at once), with `--no-commit` option; merge commits are picked/reverted against their first parent |
| **Reset**                | Reset to any commit with soft, mixed, or hard mode                                                    |
| **Tags**                 | Create lightweight or annotated tags; view tag details, push to remote, delete locally or from remote |
| **Upstream Tracking**    | Automatic local/remote branch matching based on upstream configuration, and a Set Upstream dialog      |

### Remote Operations

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/remotes.png" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/user_details.png" width="49%" />
</p>

| Feature                 | Description                                                                    |
| ----------------------- | ------------------------------------------------------------------------------ |
| **Fetch / Pull / Push** | With remote selection dialog and progress notification - fetch skips the dialog when only one remote exists |
| **Push up to Here**     | Push the current branch only up to a selected commit, keeping later commits local                  |
| **Remote Management**   | Add, edit URL, remove, and open remotes in the browser from the toolbar's settings menu |
| **Force Push**          | `--force-with-lease` (safe) or `--force` (override) modes, with visual warning |
| **Remote Checkout**     | Checkout remote branches with local tracking branch creation dialog            |
| **Pull Prompt**         | Automatic pull suggestion when checking out a branch that is behind its remote |
| **User Details**        | View and edit the `user.name`/`user.email` git will use, for this repository or globally |

### Conflict Resolution

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/conflict_detect.png" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/conflict.png" width="49%" />
</p>

| Feature                | Description                                                     |
| ---------------------- | --------------------------------------------------------------- |
| **Conflict Prediction** | Merge, rebase, cherry-pick, and revert modals preview which files would conflict, listed on hover before you run the operation |
| **Auto Detection**     | Detects conflicts during merge, rebase, cherry-pick, and revert |
| **Conflict Banner**    | Shows conflicting files with per-file status indicators         |
| **Editor Integration** | Click conflict files to open in VS Code's 3-way merge editor (respects `git.mergeEditor`) |
| **Resolve & Stage**    | Per-file "Mark as Resolved" with automatic staging              |
| **Continue / Abort**   | Buttons to continue or, after a confirmation, abort the operation |

### Diff Viewer

![Diff Viewer](https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/diff.png)

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/diff_reverse.png" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/image_diff.png" width="49%" />
</p>

| Feature                 | Description                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| **File Tree**           | Tree (with compact folders) or flat list of changed files with file icons, theme-colored status badges (Added, Modified, Deleted, Renamed, Copied), sorting by path/name/status, and arrow-key navigation |
| **Syntax Highlighting** | Powered by Shiki using your active VS Code color theme (colors, bold, italic and underline) and installed language grammars, in inline or side-by-side mode; changed characters within modified lines are highlighted |
| **Image Diff**          | Side-by-side, swipe, and onion-skin comparison for image changes                         |
| **Patch Export**        | Save any commit, or selected files/folders of it, as a `.patch` file                     |
| **Open in Editor**      | Right-click any file in the diff viewer to open it, view its changes in VS Code, or open it with your configured external diff tool (`git difftool`) - for a commit or a comparison of several |
| **Preview**             | Right-click a Markdown file to preview it as of that commit. Other files, except HTML, work with an extension that adds an optional viewer |
| **File Path Actions**   | Right-click a file to reveal it in the OS file explorer, copy its absolute path, or copy its repo-relative path |
| **Reverse Changes**     | Undo a whole file, a single hunk, or gutter-selected lines of a commit against your working tree - and copy selected lines - right from the diff |
| **Encodings**           | Non-UTF-8 files (e.g. EUC-KR, Shift_JIS) decode with a configurable fallback encoding (`gitGraphPlus.diffEncoding`) |

### Stash & Worktree

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/stash.png" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/worktree.png" width="49%" />
</p>

| Feature            | Description                                                                      |
| ------------------ | -------------------------------------------------------------------------------- |
| **Stash**          | Save, apply, pop, and drop - with untracked files and keep-index options; restore individual files or folders from a stash; view a stash in VS Code's multi-diff editor |
| **Stash in Graph** | Stash entries appear as badges in the commit graph with dedicated context menu   |
| **Worktree**       | List, add (new or existing branch, defaulting to `<repo>-worktrees/`), remove, and prune worktrees, create one straight from the commit graph context menu, open them in a new window or reveal in the file explorer, with linked branch cleanup |

### Pipelines

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/pipelines.png" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/pipelines_rerun.gif" width="49%" />
</p>

| Feature               | Description |
| --------------------- | ----------- |
| **Status in Graph**   | GitHub Actions and GitLab CI status next to each commit: hover for its runs, click it or use the commit context menu to open one. Older commits get theirs as you scroll to them (on GitHub once signed in) |
| **Pipelines View**    | Runs with their jobs and steps, searched by name, branch or commit and filtered by branch, tag or status. It follows a push or a new tag by itself |
| **Job Logs**          | Click a step to go to its part of the log, fold steps, and jump between errors |
| **Rerun & Cancel**    | Rerun only the failed jobs or everything, or cancel a run, where you have write access |
| **Signing In**        | Uses VS Code's GitHub account, the `gh` or `glab` program, or the login Git has saved; public GitHub repositories show without one |

### Advanced Tools

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/flow_init.png" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/gitflow.gif" width="49%" />
</p>

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/reflog.png" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/reflog_commits.gif" width="49%" />
</p>

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/bisect.png" width="49%" />
</p>

| Feature        | Description                                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Git Flow**   | Initialize and manage feature, bugfix, release, hotfix, support, and custom branch types in Git Flow, GitHub Flow, or GitLab Flow, from the toolbar or the commit context menu (needs [git-flow-next](https://git-flow.sh), which the menu can install) |
| **Git Bisect** | Visual bisect UI - start, mark good/bad, skip, and reset                                                                                                                                     |
| **Git LFS**    | LFS badges on tracked files, with lock, unlock, and force-unlock                                                                                                                             |
| **Submodules** | Discover submodules and switch the graph to them from the repository dropdown                                                                                                                |
| **Statistics** | Commits by author (with avatars) and a day-by-hour activity heatmap, for all time or the past year or month                                                                                                                          |
| **Reflog**     | Browse the full git reference log with semantic color-coded sub-actions (amend, squash, etc.), search, action filters, and per-branch view; double-click an entry to show its commit in the graph. Includes dangling commit detection and recovery. |

### Multi-Repository & Submodules

- Auto-discovers submodules within the workspace
- Switch between repositories via the toolbar dropdown, which is scrollable and filterable

### Source Control Sidebar

- Tree views for **Branches**, **Remotes**, **Tags**, **Stashes**, and **Worktrees** in VS Code's Source Control panel
- Prefer a dedicated sidebar? Drag any view header onto the Activity Bar to give it its own container
- Click a branch, remote branch, tag, or stash to show it in the graph; right-click for the full context menu
- Branches sorted: `main`/`master` first, then alphabetical
- Remote branches grouped into folders by `/`, like the Branches view

### Appearance & Layout

| Rounded (`rounded`) | Angular (`angular`) |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/graph_rounded.png" /> | <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/graph_angular.png" /> |

| Default (`default`) | High Contrast (`highContrast`) | Colorblind (`colorblind`) |
| :---: | :---: | :---: |
| <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/graph_rounded.png" /> | <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/graph_high_contrast.png" /> | <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/graph_colorblind.png" /> |

| Commit Details in Tabs (`tabs`) | Commit Details Combined (`combined`) |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/details_tabs.png" /> | <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/19d3ff5000f47378e87fad33d87cb10727d98aaf/resources/details_combined.png" /> |

| Feature            | Description |
| ------------------ | ----------- |
| **Graph Style**    | Rails and merge lines drawn with rounded curves or angular elbows (`gitGraphPlus.graphStyle`) |
| **Color Schemes**  | Built-in `default`, `highContrast`, and `colorblind` palettes for rails, modal pills, and tag/worktree badges (`gitGraphPlus.graphColorScheme`), or your own rail palette (`gitGraphPlus.graphColors`) |
| **Branch Colors**  | Fixed colors for branches whose name matches a pattern (`gitGraphPlus.branchColors`) |
| **Commit Details Layout** | Details and changed files in separate tabs with the diff in the panel, or side by side with the diff opening in the editor (`gitGraphPlus.commitDetails.layout`) |
| **Avatars & Dates**     | Gravatar/GitHub avatars next to author names, locally generated ones for offline use, or names only; absolute, relative, or custom-format dates |
| **Themes**              | Full support for light, dark, and high-contrast VS Code themes                                                        |

### Internationalization

- English (default), Korean, and Chinese Simplified
- Configurable via `gitGraphPlus.locale` setting
- Git terms (commit, merge, rebase, push, pull, fetch, etc.) remain untranslated

---

## Getting Started

### VS Code

1. Install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=the0807.git-graph-plus), or from [Open VSX](https://open-vsx.org/extension/the0807/git-graph-plus) in editors that use it, such as Cursor and VSCodium
2. Open a folder containing a Git repository
3. Open Git Graph+ using any of:
   - **Command Palette** - `Open Git Graph+`
   - **SCM title bar** or **Status bar** - Click the git-merge icon

> [!Tip]
> For the best experience, enable these VS Code settings:
> - `git.autofetch: true` - keeps the graph up to date by periodically fetching from all remotes
> - `git.fetchPrune: true` - removes stale remote-tracking branches on each fetch

### Orca

1. Install from [Orca Plugins](https://orca.dev/plugins/the0807/git-graph-plus): open **Settings > Plugins** in Orca, or run `orca plugin install the0807/git-graph-plus`
2. Open a workspace with a Git repository
3. Open Git Graph+ using any of:
   - **Command Palette** - `Git Graph+: Open`
   - **Status bar** - Click the branch icon
   - **Right sidebar** - The Git Graph+ panel lists branches, remotes, tags, stashes and worktrees, like the tree views in VS Code

The graph and its features are the same as in VS Code. What differs:

| In Orca | |
| --- | --- |
| **SSH workspaces** | Pick the server once from your `~/.ssh/config` in the sidebar panel. It needs a key or agent that logs in without a password. The external diff tool and showing a file in the file manager work only for local repositories. Windows servers and paired Orca servers are not supported. |
| **WSL workspaces** | Open like local ones, with nothing to set up. Git has to be installed in the distribution. The external diff tool is not available, and changes made outside Git Graph+ show up within about 5 seconds. |
| **Signing in to a remote** | Git Graph+ can't ask for a password: use a Git credential helper or an SSH agent |
| **Pipelines** | There is no GitHub sign-in button: use `gh`, `glab` or the login Git has saved. `gh` and `glab` have to be on this computer, also for SSH and WSL workspaces. |
| **Conflicts** | Conflicting files open in Orca's editor, which has no 3-way merge view |
| **File preview** | Not available: Orca has no way for a plugin to open a file's preview |
| **Terminal commands** | Classic rebase and the git-flow-next install show the command to copy instead of running it |
| **Colors and icons** | The interface follows your Orca theme, and diffs the font of Orca's editor; syntax colors and file icons are built in |
| **Settings** | Under Git Graph+ in Orca's plugin settings. Lists and maps, such as `branchColors`, are written as JSON. `loadMoreCommitCount` can't be changed, as Orca limits how many settings a plugin has. |

---

## Settings

| Setting                                | Default       | Description                                              |
| -------------------------------------- | ------------- | -------------------------------------------------------- |
| `gitGraphPlus.autoRefresh`             | `true`        | Auto-refresh on repository changes                       |
| `gitGraphPlus.timeout`                 | `60`          | Max time (seconds) to wait for a Git command before abort; commands that use the network or change the repository always get at least 10 minutes |
| `gitGraphPlus.diffEncoding`           | `auto`        | Encoding for diff content that is not valid UTF-8 (e.g. `euc-kr`); `auto` follows `files.encoding` |
| `gitGraphPlus.doubleClickCheckout.commitRow` | `true` | Double-clicking a commit row checks it out (off = select only; checkout stays in the context menu) |
| `gitGraphPlus.doubleClickCheckout.refBadge` | `true` | Double-clicking a branch/tag badge checks it out (off = the badge acts as part of the row) |
| `gitGraphPlus.initialCommitCount`      | `200`         | Commits loaded on first render / refresh (lower = faster in huge repos) |
| `gitGraphPlus.loadMoreCommitCount`     | `50`          | Extra commits fetched per **Load more commits** click    |
| `gitGraphPlus.autoLoadHistory`         | `true`        | Load more commits or pipelines automatically when scrolling near the bottom of the graph or the Pipelines list |
| `gitGraphPlus.showReflogCommits`       | `false`       | Also show reflog-only commits (e.g. pre-rebase originals), dimmed; also toggled from the graph search bar |
| `gitGraphPlus.autoWriteCommitGraph`    | `true`        | Write/refresh the repo's commit-graph file in the background (the index `git gc` writes) so large histories load ~10x faster; Git 2.37.2+, skips shallow clones and repos that opt out |
| `gitGraphPlus.commitDetails.defaultTab` | `commit`     | Tab the commit details panel opens on when a commit is selected (`commit`, `changes`) |
| `gitGraphPlus.commitDetails.layout`    | `tabs`       | Commit details layout: `tabs`, or `combined` to show the details beside the changed files and open a diff in the editor on click |
| `gitGraphPlus.locale`                  | `auto`        | UI language (`auto`, `en`, `ko`, `zh-cn`)                |
| `gitGraphPlus.graphSortOrder`          | `topological` | Commit sort order (`topological`, `date`, `author-date`) |
| `gitGraphPlus.graphStyle`              | `rounded`     | Graph line style (`rounded` curves, `angular` right-angled elbows) |
| `gitGraphPlus.interactiveRebase.mode`  | `ui`          | Interactive rebase mode (`ui` visual editor, `classic` `git rebase -i` in a terminal) |
| `gitGraphPlus.avatars`                 | `online`      | Author avatars: `online` (Gravatar, or GitHub for noreply emails, cached; people without one get the `local` avatar), `local` (generated pixel avatars, nothing sent over the network), `off` (names only) |
| `gitGraphPlus.dateType`               | `absolute`    | Graph date column: `absolute` date/time or `relative` time (e.g. "5 minutes ago"); hover shows the full date |
| `gitGraphPlus.dateFormat`             | `default`     | Absolute date format: `default` (locale's format) or `custom` (uses `dateFormatPattern`) |
| `gitGraphPlus.dateFormatPattern`      | `YYYY-MM-DD HH:mm` | Custom date pattern (tokens like `YYYY MM DD HH mm ss A`; `[text]` is literal) |
| `gitGraphPlus.dateLocale`             | `""`          | Locale for dates, e.g. `en-CA`; empty uses VS Code's default |
| `gitGraphPlus.showSignatureStatus`     | `true`        | Show GPG/SSH signature status in the graph               |
| `gitGraphPlus.showPipelineStatus`      | `true`        | Show the CI status of commits in the graph. Asks the API of the remote's own GitHub or GitLab host; when off, only the Pipelines view does |
| `gitGraphPlus.renderMarkdownInGraph`   | `true`        | Render inline Markdown (`code`, bold, italic, strikethrough, links) in graph commit subjects |
| `gitGraphPlus.commitMessageLinks`      | `[]`          | Custom `{ pattern, url }` regex rules that turn commit-message text into clickable links |
| `gitGraphPlus.autoDetectRepoLinks`     | `true`        | Auto-link `#123` and `!123` to issues and pull/merge requests of the remote in `repoLinkRemote` (GitHub, GitLab, Bitbucket, Azure DevOps, Codeberg, Gitee, hosts containing `gitlab`, `gitea` or `forgejo`, or `repoLinkHosts`) |
| `gitGraphPlus.repoLinkHosts`           | `{}`          | Map self-hosted hosts to `github`, `gitlab`, `gitea` (also for Forgejo) or `bitbucket` (Data Center) so `#123` is auto-linked there, e.g. `{ "lab.company.com": "gitlab" }` |
| `gitGraphPlus.repoLinkRemote`          | `""`          | Remote whose issues and pull requests auto-links open, e.g. `upstream` in a fork. Empty uses Git's `checkout.defaultRemote`, else `origin`, else the first remote |
| `gitGraphPlus.branchBadgeBarThickness` | `thin`        | Branch badge bar thickness (`thin`, `medium`, `thick`)   |
| `gitGraphPlus.branchColors`            | `[]`          | Fixed branch colors by name pattern (regex → hex)        |
| `gitGraphPlus.graphColorScheme`        | `default`     | Built-in colors for rails, modal pills and tag/worktree badges: `default`, `highContrast`, `colorblind` |
| `gitGraphPlus.graphColors`             | `[]`          | Custom rail palette (hex strings), replaces the scheme   |

### Operation Defaults

Preset the default options for each operation dialog under `gitGraphPlus.defaults.*` (configure in the settings of VS Code or Orca):

| Operation       | Options (under `gitGraphPlus.defaults.`)                                                     |
| --------------- | -------------------------------------------------------------------------------------------- |
| Push            | `push.force`, `push.setUpstream`, `push.allTags`                                             |
| Pull            | `pull.rebase`, `pull.stash`                                                                  |
| Fetch           | `fetch.allRemotes`                                                                           |
| Merge           | `merge.mode`, `merge.pushAfter`, `merge.deleteSource`                                        |
| Rebase          | `rebase.autostash`, `rebase.pushAfter`                                                       |
| Amend           | `amend.keepMessage`, `amend.resetDate`, `amend.resetAuthor`, `amend.only`, `amend.pushAfter` |
| Checkout        | `checkout.dirty`, `checkoutRemote.dirty`                                                     |
| Create Branch   | `createBranch.checkout`, `createBranch.publish`                                              |
| Create Tag      | `createTag.push`                                                                             |
| Cherry-pick     | `cherryPick.noCommit`, `cherryPick.pushAfter`                                                |
| Revert          | `revert.noCommit`, `revert.pushAfter`                                                        |
| Reset           | `reset.mode`                                                                                 |
| Stash           | `stashSave.includeUntracked`, `stashSave.keepIndex`                                          |
| Delete Branch   | `deleteBranch.force`, `deleteBranch.deleteRemote`                                            |
| Delete Tag      | `deleteTag.deleteRemote`                                                                     |
| Remove Worktree | `removeWorktree.deleteBranch`, `removeWorktree.forceDeleteBranch`                            |

---

## Requirements

- VS Code 1.86.0 or later, or Orca 1.4.318 or later
- Git installed and available in PATH (or, in VS Code, configured via the `git.path` setting) - Git Graph+ shows a guidance message if it can't be found

## Acknowledgements

- UI/UX ideas from [Git Graph](https://github.com/mhutchie/vscode-git-graph), [Fork](https://git-fork.com/), and [SourceGit](https://github.com/sourcegit-scm/sourcegit)
- This project does not use any code from [Git Graph](https://github.com/mhutchie/vscode-git-graph). All code has been written from scratch.
- Extension icon from [VS Code Codicons](https://github.com/microsoft/vscode-codicons), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Default file icons from [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme), licensed under [MIT](https://github.com/material-extensions/vscode-material-icon-theme/blob/main/LICENSE)

## Changelog

See [CHANGELOG.md](https://github.com/the0807/git-graph-plus/blob/19d3ff5000f47378e87fad33d87cb10727d98aaf/CHANGELOG.md) for release history.

## License

[Apache-2.0](https://github.com/the0807/git-graph-plus/blob/19d3ff5000f47378e87fad33d87cb10727d98aaf/LICENSE)
