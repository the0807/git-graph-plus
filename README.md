# Git Graph+

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code-007ACC?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTYiIHZpZXdCb3g9IjAgMCAxNiAxNiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiBmaWxsPSJ3aGl0ZSI+PHBhdGggZD0iTTE1LjQzNCAxLjcyODg3TDEyLjE0IDAuMTQ0ODc1QzEyLjAwMiAwLjA3ODg3NSAxMS44NTUgMC4wNDY4NzUgMTEuNzA5IDAuMDQ2ODc1QzExLjM1MyAwLjA0Njg3NSAxMS4xOCAwLjIxMTg3NSAxMS4xNTUgMC4yMjg4NzVDMTEuMDczIDAuMjcwODc1IDExLjAwNSAwLjMzNzg3NSAxMS4wMDQgMC4zMzg4NzVMNC42OTggNi4wODg4OEwxLjk1MSA0LjAwNDg4QzEuODMyIDMuOTEzODggMS42OSAzLjg2OTg3IDEuNTQ4IDMuODY5ODdDMS4zODcgMy44Njk4NyAxLjIyNiAzLjkyNzg4IDEuMSA0LjA0Mjg4TDAuMjE5IDQuODQzODdDMC4wNzQgNC45NzU4NyAwLjAwMSA1LjE1Njg4IDAuMDAxIDUuMzM2ODdDMC4wMDEgNS41MTY4NyAwLjA3MyA1LjY5Njg4IDAuMjE4IDUuODI4ODhMMi42IDguMDAwODhMMC4yMTcgMTAuMTcxOUMwLjA3MiAxMC4zMDM5IDAgMTAuNDgzOSAwIDEwLjY2MzlDMCAxMC44NDM5IDAuMDczIDExLjAyNDkgMC4yMTggMTEuMTU2OUwxLjA5OSAxMS45NTc5QzEuMjI2IDEyLjA3MjkgMS4zODYgMTIuMTMwOSAxLjU0NyAxMi4xMzA5QzEuNjg4IDEyLjEzMDkgMS44MyAxMi4wODU5IDEuOTUgMTEuOTk1OUw0LjY5NyA5LjkxMTg3TDExLjAwMyAxNS42NjE5QzExLjAwMyAxNS42NjE5IDExLjA3MiAxNS43Mjk5IDExLjE1NSAxNS43NzE5QzExLjE3OSAxNS43ODg5IDExLjM1MyAxNS45NTI5IDExLjcwOSAxNS45NTI5QzExLjg1NSAxNS45NTI5IDEyLjAwMyAxNS45MjA5IDEyLjE0MSAxNS44NTQ5TDE1LjQzNSAxNC4yNzA5QzE1Ljc4MSAxNC4xMDQ5IDE2LjAwMSAxMy43NTM5IDE2LjAwMSAxMy4zNjk5VjIuNjI4ODhDMTYuMDAxIDIuMjQ0ODcgMTUuNzgxIDEuODk0ODggMTUuNDM1IDEuNzI3ODdMMTUuNDM0IDEuNzI4ODdaTTcuMjE3IDcuOTk5ODhMMTIuMDAyIDQuMzY5ODdWMTEuNjI5OUw3LjIxNyA3Ljk5OTg4WiIvPjwvc3ZnPg==)](https://marketplace.visualstudio.com/items?itemName=the0807.git-graph-plus)
[![Open VSX](https://img.shields.io/badge/Open%20VSX-a60ee5?style=for-the-badge&logo=openvsx&logoColor=white)](https://open-vsx.org/extension/the0807/git-graph-plus)
[![Orca Plugins](https://img.shields.io/badge/Orca-262626?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB3aWR0aD0iMzE4LjYwMjMzIiBoZWlnaHQ9IjIwMi42NjY2NyIgdmlld0JveD0iMCAwIDMxOC42MDIzMiAyMDIuNjY2NjciIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI%2BPGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoLTYuNjY2NjY2OSwtNzAuNjY2NjY5KSI%2BPHBhdGggc3R5bGU9ImZpbGw6I2ZmZmZmZiIgZD0ibSAxNzcuODEzMTEsMjQ4LjMzMzM0IGMgMjMuODIzMDQsLTQxLjI5NzkzIDQwLjU0MDQ1LC02Ni44NDYyNiA0OS41MTIwNywtNzUuNjY2NjcgNi44MTY4NSwtNi43MDE5NiAxMC4wNzM3MywtOC43Mzc0IDIwLjA3MjY1LC0xMi41NDQ3NSAzNC41NzgyMiwtMTMuMTY2NTUgNjEuMDQ2NzQsLTI2Ljc4NzMzIDcyLjM3MjIyLC0zNy4yNDI5NSA5LjYyOTI0LC04Ljg4OTY2IDkuMzQyODYsLTkuMDExNDIgLTIzLjQzNjcxLC05Ljk2NCAtMzUuNzE3NTYsLTEuMDM3OTYgLTQzLjcyOTg5LDAuNDIxMTkgLTYyLjE3NTQ2LDExLjMyMyAtMTYuNzIxMTgsOS44ODI2NSAtMzQuMjAxMDMsMzAuMTEyMjUgLTQyLjc0NzA0LDQ5LjQ3MTU3IC0yLjU3MzUzLDUuODI5ODUgLTE0LjgxMjk0LDQ0LjMwNTYgLTI3Ljk2Mzk5LDg3LjkwNzQ3IC0yLjg2MDM2LDkuNDgzNDMgLTMuMDI0NjYsMTEuNzE2MzMgLTAuODYyMTMsMTEuNzE2MzMgMC40NDM4MiwwIDcuMjk2NTksLTExLjI1IDE1LjIyODM5LC0yNSB6IG0gLTY1LjE0NjQ0LC04LjMyMjY3IEMgMTIwLDIzOS4zMzI2IDEzMC41LDIzNy41MDk3OSAxMzYsMjM1Ljk1OTk4IGMgNS41LC0xLjU0OTggMTIuMjUsLTMuMTM3ODMgMTUsLTMuNTI4OTUgMi43NSwtMC4zOTExMSA1LC0wLjk1NDg1IDUsLTEuMjUyNzUgMCwtMC4yOTc4OSAyLjE1MTM1LC03LjU4NDg3IDQuNzgwNzgsLTE2LjE5MzI4IDguNDkyMDksLTI3LjgwMjAxIDEyLjIxMzM0LC00MC40MTYyOSAyMS4xMzc0NywtNzEuNjUxNjYgNC44MTg5MSwtMTYuODY2NjcgMTEuMjM1MDIsLTM5LjE4NSAxNC4yNTgwMiwtNDkuNTk2MzAxIDUuMTI4MDMsLTE3LjY2MTAzIDUuNzQ3NjMsLTIzLjA3MDM3IDIuNjQyNTMsLTIzLjA3MDM3IC0xLjg0ODg3LDAgLTQuMDcwNDgsNi45MDgyOTMgLTE2LjcyMjQzLDUyLjAwMDAwMSAtMjEuNzg5NzUsNzcuNjU4OTYgLTIwLjgwODA2LDc0Ljc0MzkzIC0yNi44NDc5NCw3OS43MjI1MSAtNy41OTI1LDYuMjU4MzggLTI1LjAzOTE2LDE0LjgyNTI0IC0zNi4xMDg1NiwxNy43MzA0NCAtMTcuMDk0Nyw0LjQ4NjU2IC0zMy40MTA1OTksMy44NjcyNCAtNTMuMTE2NzY1LC0yLjAxNjIyIC0xOC41NjkyNDIsLTUuNTQ0MDMgLTIzLjE0MjY2MiwtNS44MDI4NCAtMzMuNjM5NzU0LC0xLjkwMzcgLTUuODc1NDI0LDIuMTgyNDIgLTkuODY0MTUyLDUuMDQzNjMgLTE2LjcxNjY4NCwxMS45OTEyNyAtNC45NSw1LjAxODcgLTkuMDAwMDAwMSwxMC4wMjg4NCAtOS4wMDAwMDAxLDExLjEzMzY0IDAsMS43NTE3NCA1LjkyNzY5MjEsMi4wMDI5OSA0Ni4zMzMzMzUxLDEuOTYzODMgMjUuNDgzMzM0LC0wLjAyNDcgNTIuMzMzMzM4LC0wLjU5OTY5IDU5LjY2NjY2OCwtMS4yNzc3NyB6IE0gMjUyLjY5NTEzLDEwNC42MzcwOCBjIDEyLjE4MjY3LC0zLjQ4NjUxIDE1Ljc3MzA0LC03Ljg5NTUwMyA5LjYzODIxLC0xMS44MzU3NzMgLTEwLjE5Mjk2LC02LjU0NjcyNiAtMzYuMTk4NDksLTEuNzczMDEgLTQxLjE5NDM2LDcuNTYxODYzIC0xLjI1NTYsMi4zNDYxIC0wLjk4Njk4LDMuMjAzNyAxLjY4MzUzLDUuMzc1IDIuNjk0NzEsMi4xOTA5OCA0LjU5OTkxLDIuNDc2OTEgMTIuNTM5MjgsMS44ODE4OSA1LjE0ODk5LC0wLjM4NTkgMTIuOTQ4OTksLTEuNzI4MjQgMTcuMzMzMzQsLTIuOTgyOTggeiIgLz48L2c%2BPC9zdmc%2B)](https://orca.dev/plugins/the0807/git-graph-plus)

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-555?style=for-the-badge)](https://github.com/the0807/git-graph-plus/blob/1675c2c674607a57a20ac28b24ddde4656275a3a/LICENSE)

[한국어](https://github.com/the0807/git-graph-plus/blob/1675c2c674607a57a20ac28b24ddde4656275a3a/README.ko.md)

A modern, full-featured Git GUI for VS Code and [Orca](https://github.com/stablyai/orca). Visualize your commit history, manage branches, and perform advanced git operations - all without leaving your editor.

> Staging, committing, and inline blame use the built-in Source Control of VS Code or Orca. Git Graph+ focuses on everything else.

![Git Graph+](https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/main.gif)

---

## Highlights

- **Interactive Commit Graph** - Color-coded rails, a Simplify mode and collapsible merges to tame busy histories, and branches you can pin to the left
- **Fast on Large Repositories** - Background commit-graph indexing (about 10x faster loading), auto-loading history as you scroll, and lazy signature checks
- **Full Git Workflow** - Branch, merge, rebase, cherry-pick, revert, reset, stash, worktree, tags, and remotes - drag one branch onto another to rebase or merge it, and undo the last action
- **Interactive Rebase** - Keyboard-driven, drag-to-reorder editor that also folds in the `fixup!`/`squash!`/`amend!` commits you create from the graph, or classic `git rebase -i` in a terminal
- **Conflict Prediction & Resolution** - See which files would conflict before you merge, rebase, cherry-pick, or revert, then resolve in VS Code's merge editor
- **Built-in Diff Viewer** - Highlighted with your own VS Code color theme, with image diffs, a file's history in the graph, and undoing a file, hunk, or single lines
- **CI Pipelines** - GitHub Actions and GitLab CI status on each commit, with the jobs, steps and logs of every run, and rerun or cancel
- **Advanced Git Tooling** - Git Flow, Bisect, LFS file locks, Submodules, Statistics, and Reflog with dangling-commit recovery

---

## Features

### Commit Graph & History

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/simplify.gif" alt="Simplifying the graph and collapsing a merge" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/file_history.gif" alt="Stepping through the commits that changed a file" width="49%" />
</p>

![Pinning a release branch, which moves it to the lane next to develop](https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/pin_branches.gif)

| Feature                 | Description                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Simplify & Collapse Merges** | Simplify hides linear runs and keeps branch tips, merges, and fork points; fold any merge (click its dot or press ←/→) or all of them at once, with a `+N` badge for hidden commits |
| **Badges That Fit** | A commit with more branches and tags than the column has room for shows the first ones and a count of the others by kind (`+3`), so its message stays in view; hover or click a count to see them and use them as on the row |
| **Column Widths**       | Drag the line before the Author, SHA or Date column to resize it; double-click it to fit the column again |
| **Follow Messages**     | When the graph is wide, scrolling moves it sideways to keep the commit messages in view. The pin button in the search bar, shown for such graphs, turns this off |
| **Pinned Branches**     | Keep branches such as `main` and `develop` in the leftmost lanes: right-click a branch and choose Pin to Left, then Move Left / Move Right to order them. A branch and its upstream are pinned as one. A pin above the node marks them; remembered per repository |
| **Reflog Commits**      | Optionally show reflog-only commits (e.g. pre-rebase originals) in the graph, drawn with gray lines and dashed nodes |
| **Commit Details**      | Click any commit to view its author and committer, signature, changed files, lines added and deleted, and full diffs in a resizable bottom panel, as tabs or side by side; hover a parent SHA for a preview card |
| **Markdown Messages**   | Commit messages containing Markdown render formatted in the details panel, with a Markdown/Plain toggle; graph subjects render inline Markdown too, and can be followed by the start of the message body (`gitGraphPlus.showCommitBody`, off by default) |
| **Commit Links**        | Issue, PR, and merge-request references in commit messages become clickable links - GitHub, GitLab, Bitbucket, Azure DevOps, Gitea, Forgejo and Gitee auto-detected from the remote, plus custom regex rules |
| **Commit Comparison**   | Select a base commit, then click another to compare - select multiple commits to toggle a combined changes panel, or compare any commit to your working tree |
| **Search**              | Find commits by message, author, hash, branch, tag, or `HEAD`, in the whole history and not just the loaded commits - with result highlighting and Enter / Shift+Enter navigation. Click the current branch at the top left to jump to HEAD |
| **File History**        | Right-click a changed file to mark the commits that changed it in the graph, across renames, and step through what each one did to it |
| **Keyboard Navigation** | Move the graph selection with arrow keys; Ctrl/Cmd jumps to the first parent or newest child, remembering the path back. Ctrl/Cmd+1/2/3/4 switch views, Ctrl/Cmd+F searches, Ctrl/Cmd+R refreshes |
| **Branch Filter**       | Show only commits reachable from the current branch or one or more selected ones, or filter by local/remote source                     |
| **Uncommitted Changes** | Shows pending uncommitted changes as a virtual node with the number of files, which stays in view at the top while you scroll. Hover over it for how many are staged, modified, added and deleted. Clicking it opens the VS Code SCM view for staging/committing. |
| **Changes in Worktrees** | Shows the uncommitted changes of the other worktrees above the commit each has checked out, and says when one is rebasing or on a detached HEAD. Click to see the files and their diffs, double-click to open the worktree. |
| **Push Status**         | Blue dot for local-only commits (not pushed), gray dot for remote-only commits (remote ahead)                         |
| **Signature Status**    | An icon says whether a commit's GPG or SSH signature is verified, unverified or invalid |

### Branch & Tag Management

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/interactively_rebase.gif" alt="Reordering commits in an interactive rebase" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/drag_merge.gif" alt="Dragging a branch onto another to merge it, then undoing the merge" width="49%" />
</p>

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/reset.png" alt="The reset dialog with the commits that leave the branch" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/clean_up_branches.png" alt="Cleaning up merged branches" width="49%" />
</p>

| Feature                  | Description                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| **Branch Operations**    | Create, rename, delete, and checkout branches; checkout a commit in detached HEAD; fast-forward a branch to its remote, with or without checking it out. Before a delete, lists the commits only that branch has |
| **Branch Cleanup**       | Delete the local branches merged into the default branch, or whose remote branch is gone, together: from the toolbar's menu or the sidebar's Branches view |
| **Branch Toolbar**       | One button's menu: create a branch or worktree from the current branch, or a tag on the current commit, with Lean Sync (rebase the current branch onto the default branch), Lean Finish (merge it into the default branch) in repositories without a Git Flow setup, and a nested menu for Git Flow, GitHub Flow, or GitLab Flow |
| **Amend**                | Amend the last commit from its context menu: fold in the staged changes, edit the message, or reset the date or author |
| **Merge**                | Default (fast-forward when possible), `--no-ff`, and squash merge strategies, with optional push after and source branch deletion |
| **Rebase**               | Rebase onto a branch or commit, or interactively from a branch, a multi-commit selection, or the root commit: a keyboard-driven editor with drag-to-reorder, an action per commit (pick, reword, edit, squash, fixup, drop), drop warnings, and an autosquash toggle that folds `fixup!`/`squash!`/`amend!` commits into their targets. An optional classic mode runs `git rebase -i` in an integrated terminal (`gitGraphPlus.interactiveRebase.mode`) |
| **Drag to Rebase/Merge** | Drag one branch onto another in the graph to rebase it onto, or merge it into, the target             |
| **Squash Commits**       | Select multiple consecutive commits in the graph and squash them into one                             |
| **Fixup / Squash / Amend Commit** | Commit staged changes as a `fixup!` or `squash!` of any commit straight from its context menu, or an `amend!` that also replaces its message (staged changes optional), ready for autosquash |
| **Cherry-pick & Revert** | Apply or undo specific commits (one or several selected at once), with `--no-commit` option; merge commits are picked/reverted against their first parent |
| **Reset**                | Reset to any commit with soft, mixed, or hard mode                                                    |
| **Undo Last Action**     | Take back the last commit, amend, merge, pull, rebase, cherry-pick, revert, reset or checkout from the toolbar's menu, after seeing which commits leave or come back; uncommitted changes are kept, and undoing again redoes it |
| **Tags**                 | Create lightweight or annotated tags; view tag details, push to a remote you pick (or all of them), with its commits first when they are not there yet; delete locally or from the remote you pick. A cloud on a tag's badge says that it is on a remote |
| **Upstream Tracking**    | Automatic local/remote branch matching based on upstream configuration, and a Set Upstream dialog      |

### Remote Operations

![The pull requests of branches on their badges, and the tags a badge count stands for](https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/pull_requests.png)

| Feature                 | Description                                                                    |
| ----------------------- | ------------------------------------------------------------------------------ |
| **Fetch / Pull / Push** | Push any local branch, not only the checked-out one. With remote selection dialog and progress notification - fetch skips the dialog when only one remote exists. Fetch gets every tag, and when some differ from the remote's, lets you pick those to replace. Force push with `--force-with-lease` (safe) or `--force` (override), with a visual warning |
| **Push up to Here**     | Push a branch, checked out or not, only up to a selected commit, keeping later commits local       |
| **Remote Management**   | Add, edit URL, remove, and open remotes in the browser from the toolbar's menu |
| **Pull Requests on Branches** | See on a branch's badge whether its pull or merge request is open, a draft, merged (also when squashed) or closed, or has conflicts or requested changes, and click it to open it in the browser - on GitHub and GitLab |
| **Create Pull Request** | Open the page that creates a pull or merge request from a pushed branch, from its menu in the graph or the sidebar - on GitHub, GitLab, Bitbucket, Azure DevOps, Gitea, Forgejo and Gitee |
| **Checkout**            | Double-click a commit, branch or tag to check it out, or use its menu. A remote branch gets a local one that tracks it, and a branch that is behind its remote offers to pull |
| **User Details**        | View and edit the `user.name`/`user.email` git will use, for this repository or globally |

### Conflict Resolution

![Seeing which files will conflict, resolving them in the merge editor and continuing the merge](https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/conflict.gif)

| Feature                | Description                                                     |
| ---------------------- | --------------------------------------------------------------- |
| **Conflict Prediction** | Merge, rebase, cherry-pick, and revert modals preview which files would conflict, listed on hover before you run the operation; click to keep the list open |
| **Conflict Banner**    | Lists the conflicting files with their status; mark each one as resolved (which stages it), then continue or, after a confirmation, abort the operation |
| **Editor Integration** | Click conflict files to open in VS Code's 3-way merge editor (respects `git.mergeEditor`) |

### Diff Viewer

![Diff Viewer](https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/diff.png)

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/diff_reverse.gif" alt="Undoing a single line of a commit" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/image_diff.gif" alt="Comparing two versions of an image by swiping and fading" width="49%" />
</p>

| Feature                 | Description                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| **File Tree**           | Tree (with compact folders) or flat list of changed files with file icons, theme-colored status badges (Added, Modified, Deleted, Renamed, Copied), sorting by path/name/status, lines added and deleted per file (off by default), and arrow-key navigation |
| **Syntax Highlighting** | Powered by Shiki using your active VS Code color theme (colors, bold, italic and underline) and installed language grammars, in inline or side-by-side mode; changed characters within modified lines are highlighted |
| **Image Diff**          | Side-by-side, swipe, and onion-skin comparison for image changes                         |
| **Patch Export**        | Save any commit, or selected files/folders of it, as a `.patch` file                     |
| **File Menu**           | Right-click a file to open it, view its changes in VS Code, or open it with your configured external diff tool (`git difftool`) - for a commit or a comparison of several; or to reveal it in the OS file explorer and copy its absolute or repo-relative path |
| **Preview**             | Right-click a Markdown file to preview it as of that commit. Other files, except HTML, work with an extension that adds an optional viewer |
| **Reverse Changes**     | Undo a whole file, a single hunk, or gutter-selected lines of a commit against your working tree - and copy selected lines - right from the diff |
| **Encodings**           | Non-UTF-8 files (e.g. EUC-KR, Shift_JIS) decode with a configurable fallback encoding (`gitGraphPlus.diffEncoding`) |

### Stash & Worktree

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/stash.png" alt="The menu of a stash in the graph" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/worktree.png" alt="Adding a worktree" width="49%" />
</p>

![The uncommitted changes of another worktree, with the diff of one of its files](https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/worktree_changes.png)

| Feature            | Description                                                                      |
| ------------------ | -------------------------------------------------------------------------------- |
| **Stash**          | Save, apply, pop, and drop - with untracked files and keep-index options; create a branch from a stash; restore individual files or folders from it; view it in VS Code's multi-diff editor |
| **Stash in Graph** | Stash entries appear as badges in the commit graph with dedicated context menu   |
| **Worktree**       | List, add (new or existing branch, defaulting to `<repo>-worktrees/`), remove, and prune worktrees, create one straight from the commit graph context menu, pull the branch of another worktree without opening it (fast-forward only), open them in a new window or reveal in the file explorer, with linked branch cleanup |

### Pipelines

![Going from a failed commit to the error in the log, and rerunning the failed jobs](https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/pipelines_rerun.gif)

| Feature               | Description |
| --------------------- | ----------- |
| **Status in Graph**   | GitHub Actions and GitLab CI status next to each commit: hover for its runs, click it or use the commit context menu to open one, there also in the browser. Older commits get theirs as you scroll to them (on GitHub once signed in) |
| **Pipelines View**    | Runs searched by branch, commit title or hash and filtered by branch, tag, pull request or status among all of the remote's. It follows a push or a new tag by itself |
| **Job Diagram**       | A run's jobs as cards with lines for what waits for what: on GitHub as its workflow file says, with the jobs still to come, on GitLab by stage. Point at a card to see what it has to do with |
| **Job Logs**          | Click a job for its log below the diagram, opened at the step that failed. Search it, jump between errors, fold steps, wrap lines, and read it in its own colors |
| **Rerun & Cancel**    | Rerun a single job, only the failed ones or everything, or cancel a run (on GitLab also a single job, and start a manual one), where you have write access |
| **Earlier Attempts**  | A rerun says which attempt it is. Pick an earlier one beside its title for its jobs and logs; on GitLab, the log of a retried job has its earlier attempts too |
| **Signing In**        | Uses VS Code's GitHub account, the `gh` or `glab` program, or the login Git has saved; public GitHub and GitLab repositories show without one |

### Advanced Tools

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/flow_init.png" alt="Choosing a workflow" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/gitflow.gif" alt="Finishing a hotfix with Git Flow" width="49%" />
</p>

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/reflog.png" alt="The reflog view" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/reflog_commits.gif" alt="Recovering a deleted branch from reflog commits" width="49%" />
</p>

<p>
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/bisect.png" alt="A bisect in progress" width="49%" />
  <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/stats.png" alt="Commit statistics" width="49%" />
</p>

| Feature        | Description                                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Git Flow**   | Initialize and manage feature, bugfix, release, hotfix, support, and custom branch types in Git Flow, GitHub Flow, or GitLab Flow, from the toolbar or the commit context menu (needs [git-flow-next](https://git-flow.sh), which the menu can install) |
| **Git Bisect** | Visual bisect UI - start, mark good/bad, skip, and reset                                                                                                                                     |
| **Git LFS**    | LFS badges on tracked files, with lock, unlock, and force-unlock                                                                                                                             |
| **Multiple Repositories** | Finds the repositories nested in the workspace and their submodules; switch between them from the toolbar's dropdown, which has a filter |
| **Statistics** | Commits by author (with avatars) and a day-by-hour activity heatmap, for all time or the past year or month                                                                                                                          |
| **Reflog**     | Browse the full git reference log with semantic color-coded sub-actions (amend, squash, etc.), search, action filters, and per-branch view; double-click an entry to show its commit in the graph. Includes dangling commit detection and recovery. |

### Source Control Sidebar

- **Tree Views** - Branches, Remotes, Tags, Stashes, and Worktrees in VS Code's Source Control panel
- **Own Container** - Drag any view header onto the Activity Bar for a dedicated sidebar
- **Show in Graph** - Click a branch, remote branch, tag, or stash to show it in the graph; right-click for the full context menu

### Appearance & Layout

| Rounded, default colors (`rounded`, `default`) | Angular (`angular`) |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/graph_rounded.png" alt="Rounded graph lines in the default colors" /> | <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/graph_angular.png" alt="Angular graph lines" /> |

| High Contrast (`highContrast`) | Colorblind (`colorblind`) |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/graph_high_contrast.png" alt="High-contrast colors" /> | <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/graph_colorblind.png" alt="Colorblind-friendly colors" /> |

| Commit Details in Tabs (`tabs`) | Commit Details Combined (`combined`) |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/details_tabs.png" alt="Commit details in tabs" /> | <img src="https://raw.githubusercontent.com/the0807/git-graph-plus/1675c2c674607a57a20ac28b24ddde4656275a3a/resources/details_combined.png" alt="Commit details beside the changed files" /> |

| Feature            | Description |
| ------------------ | ----------- |
| **Graph Style**    | Rails and merge lines drawn with rounded curves or angular elbows (`gitGraphPlus.graphStyle`) |
| **Color Schemes**  | Built-in `default`, `highContrast`, and `colorblind` palettes for rails, modal pills, and tag/worktree badges (`gitGraphPlus.graphColorScheme`), or your own rail palette (`gitGraphPlus.graphColors`). The default palette is darker on light themes. Branches whose name matches a pattern can have a fixed color (`gitGraphPlus.branchColors`) |
| **Commit Details Layout** | Details and changed files in separate tabs with the diff in the panel, or side by side with the diff opening in the editor (`gitGraphPlus.commitDetails.layout`) |
| **Font & Size**    | Diffs use your editor's font and size; the rest of the interface grows or shrinks slightly with `editor.fontSize` |
| **Avatars & Dates**     | Gravatar/GitHub avatars next to author names, locally generated ones for offline use, or names only; absolute, relative, or custom-format dates, of the author or the committer (`gitGraphPlus.dateSource`) |
| **Themes & Languages**  | Full support for light, dark, and high-contrast VS Code themes; English, Korean, and Simplified Chinese UI |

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
> - `git.autofetch: true` - keeps the graph up to date by periodically fetching from the current branch's remote (`all` for every remote)
> - `git.fetchPrune: true` - removes stale remote-tracking branches on each fetch

### Orca

1. Install from [Orca Plugins](https://orca.dev/plugins/the0807/git-graph-plus): open Settings > Plugins in Orca, or run `orca plugin install the0807/git-graph-plus`
2. Open a workspace with a Git repository
3. Open Git Graph+ using any of:
   - **Command Palette** - `Git Graph+: Open`
   - **Status bar** - Click the branch icon
   - **Right sidebar** - The Git Graph+ panel lists branches, remotes, tags, stashes and worktrees, like the tree views in VS Code

The graph and its features are the same as in VS Code. What differs:

| In Orca | |
| --- | --- |
| **SSH workspaces** | Pick the server once from your `~/.ssh/config` in the sidebar panel. It needs a key or agent that logs in without a password. The external diff tool and showing a file in the file manager work only for local repositories. Windows servers are not supported. |
| **Paired Orca servers** | Orca does not let plugins run Git there. Enter a command that opens a shell on the server once in the sidebar panel, such as `ssh -T -o ServerAliveInterval=15 my-server sh` or `docker exec -i my-container sh`. It runs on this computer, must not ask for anything, and gets few of your environment variables: set others, such as `DOCKER_HOST`, in the command. Servers that Orca set up over SSH work as SSH workspaces do. The same limits apply. |
| **WSL workspaces** | Open like local ones, with nothing to set up. Git has to be installed in the distribution. The external diff tool is not available, and changes made outside Git Graph+ show up within about 5 seconds. |
| **Signing in to a remote** | Git Graph+ can't ask for a password: use a Git credential helper or an SSH agent |
| **Auto fetch** | Built in, as Orca has none: every 3 minutes while the graph is in view, it fetches the current branch's remote and removes remote-tracking branches deleted there (to keep those, run `git config --global fetch.prune false`). Auto Fetch and Auto Fetch Period in the plugin settings change it, for example when your SSH agent asks you to approve every fetch. |
| **Pipelines** | There is no GitHub sign-in button: use `gh`, `glab` or the login Git has saved. `gh` and `glab` have to be on this computer, also for SSH and WSL workspaces. |
| **Pull requests** | Opened or merged in the browser, they show up on the badges within about 30 seconds, or 5 minutes without a login. VS Code looks as soon as you are back in its window, which Orca doesn't tell plugins about. |
| **Conflicts** | Conflicting files open in Orca's editor, which has no 3-way merge view |
| **File preview** | Not available: Orca has no way for a plugin to open a file's preview |
| **Terminal commands** | Classic rebase and the git-flow-next install show the command to copy instead of running it |
| **Colors and icons** | The interface follows your Orca theme, and diffs the font of Orca's editor; syntax colors and file icons are built in |
| **Settings** | Under Git Graph+ in Orca's plugin settings. Lists and maps, such as `branchColors`, are written as JSON. `showWorktreeChanges`, `showPullRequests`, `showCommitBody` and `dateSource` are not among them: the changes of other worktrees and pull requests always show, the message body never does in the graph, and commits have their author date. |

---

## Settings

<details>
<summary>All settings</summary>

| Setting                                | Default       | Description                                              |
| -------------------------------------- | ------------- | -------------------------------------------------------- |
| `gitGraphPlus.autoRefresh`             | `true`        | Auto-refresh on repository changes                       |
| `gitGraphPlus.timeout`                 | `60`          | Max time (seconds) to wait for a Git command before abort; commands that use the network or change the repository always get at least 10 minutes |
| `gitGraphPlus.diffEncoding`           | `auto`        | Encoding for diff content that is not valid UTF-8 (e.g. `euc-kr`); `auto` follows `files.encoding` |
| `gitGraphPlus.doubleClickCheckout.commitRow` | `true` | Double-clicking a commit row checks it out (off = select only; checkout stays in the context menu) |
| `gitGraphPlus.doubleClickCheckout.refBadge` | `true` | Double-clicking a branch/tag badge checks it out (off = the badge acts as part of the row) |
| `gitGraphPlus.initialCommitCount`      | `200`         | Commits loaded on first render / refresh (lower = faster in huge repos) |
| `gitGraphPlus.autoLoadHistory`         | `true`        | Load more commits or pipelines automatically when scrolling near the bottom of the graph, the Pipelines list or the commits in a dialog |
| `gitGraphPlus.showReflogCommits`       | `false`       | Also show reflog-only commits (e.g. pre-rebase originals), dimmed; also toggled from the graph search bar |
| `gitGraphPlus.showWorktreeChanges`     | `true`        | Show the uncommitted changes of other worktrees in the graph, read every 5 seconds while it is in view |
| `gitGraphPlus.autoWriteCommitGraph`    | `true`        | Write/refresh the repo's commit-graph file in the background (the index `git gc` writes) so large histories load ~10x faster; Git 2.37.2+, skips shallow clones and repos that opt out |
| `gitGraphPlus.commitDetails.defaultTab` | `commit`     | Tab the commit details panel opens on; selecting another commit keeps the tab you are on (`commit`, `changes`) |
| `gitGraphPlus.commitDetails.layout`    | `tabs`       | Commit details layout: `tabs`, or `combined` to show the details beside the changed files and open a diff in the editor on click |
| `gitGraphPlus.locale`                  | `auto`        | UI language (`auto`, `en`, `ko`, `zh-cn`); Git terms such as commit and merge stay untranslated |
| `gitGraphPlus.graphSortOrder`          | `topological` | Commit sort order (`topological`, `date`, `author-date`) |
| `gitGraphPlus.graphStyle`              | `rounded`     | Graph line style (`rounded` curves, `angular` right-angled elbows) |
| `gitGraphPlus.interactiveRebase.mode`  | `ui`          | Interactive rebase mode (`ui` visual editor, `classic` `git rebase -i` in a terminal) |
| `gitGraphPlus.avatars`                 | `online`      | Author avatars: `online` (Gravatar, or GitHub for noreply emails, cached; people without one get the `local` avatar), `local` (generated pixel avatars, nothing sent over the network), `off` (names only) |
| `gitGraphPlus.dateType`               | `absolute`    | Graph date column: `absolute` date/time or `relative` time (e.g. "5m ago"); hover shows the full date |
| `gitGraphPlus.dateSource`             | `author`      | Commit date shown in the graph and in lists of commits: `author` (first written) or `committer` (last rewritten, e.g. by an amend or a rebase, as on GitHub) |
| `gitGraphPlus.dateFormatPattern`      | `""`          | Pattern for absolute dates, e.g. `YYYY-MM-DD HH:mm` (tokens like `YYYY MM DD HH mm ss A`; `[text]` is literal); empty uses the locale's format |
| `gitGraphPlus.dateLocale`             | `""`          | Locale for dates, e.g. `en-CA`; empty uses VS Code's default |
| `gitGraphPlus.showSignatureStatus`     | `true`        | Show GPG/SSH signature status in the graph: verified, unverified, or invalid (the commit was changed after signing, or the key was revoked) |
| `gitGraphPlus.showPipelineStatus`      | `true`        | Show the CI status of commits in the graph. Asks the API of the remote's own GitHub or GitLab host; when off, only the Pipelines view does |
| `gitGraphPlus.showPullRequests`        | `true`        | Show the pull or merge requests of branches on their badges in the graph. Asks the API of the remote's own GitHub or GitLab host every 30 seconds while the graph is in view, or every 5 minutes without a login |
| `gitGraphPlus.animations`              | `true`        | Animate the graph, menus, dialogs and panels as they open, close or change. Also off with the system's reduced motion setting |
| `gitGraphPlus.renderMarkdownInGraph`   | `true`        | Render inline Markdown (`code`, bold, italic, strikethrough, links) in graph commit subjects |
| `gitGraphPlus.showCommitBody`          | `false`       | Show the start of the message body after the subject in the graph, dimmed, where the row has room |
| `gitGraphPlus.commitMessageLinks`      | `[]`          | Custom `{ pattern, url }` regex rules that turn commit-message text into clickable links |
| `gitGraphPlus.autoDetectRepoLinks`     | `true`        | Auto-link `#123` and `!123` to issues and pull/merge requests of the remote in `repoLinkRemote` (GitHub, GitLab, Bitbucket, Azure DevOps, Codeberg, Gitee, hosts containing `gitlab`, `gitea` or `forgejo`, or `repoLinkHosts`) |
| `gitGraphPlus.repoLinkHosts`           | `{}`          | Map self-hosted hosts to `github`, `gitlab`, `gitea` (also for Forgejo) or `bitbucket` (Data Center) so `#123` is auto-linked there, e.g. `{ "lab.company.com": "gitlab" }` |
| `gitGraphPlus.repoLinkRemote`          | `""`          | Remote whose issues and pull requests auto-links open, e.g. `upstream` in a fork. Empty uses Git's `checkout.defaultRemote`, else `origin`, else the first remote |
| `gitGraphPlus.branchColors`            | `[]`          | Fixed branch colors by name pattern (regex → hex)        |
| `gitGraphPlus.graphColorScheme`        | `default`     | Built-in colors for rails, modal pills and tag/worktree badges: `default`, `highContrast`, `colorblind` |
| `gitGraphPlus.graphColors`             | `[]`          | Custom rail palette (hex strings), replaces the scheme   |

</details>

### Operation Defaults

Preset the default options for each operation dialog under `gitGraphPlus.defaults.*` (configure in the settings of VS Code or Orca):

<details>
<summary>Options of each operation</summary>

| Operation       | Options (under `gitGraphPlus.defaults.`)                                                     |
| --------------- | -------------------------------------------------------------------------------------------- |
| **Push**        | `push.force`, `push.setUpstream`, `push.allTags`                                             |
| **Pull**        | `pull.rebase`, `pull.stash`                                                                  |
| **Fetch**       | `fetch.allRemotes`                                                                           |
| **Merge**       | `merge.mode`, `merge.pushAfter`, `merge.deleteSource`                                        |
| **Merge by dragging** | `dragMerge.mode`                                                                             |
| **Rebase**      | `rebase.autostash`, `rebase.pushAfter`                                                       |
| **Amend**       | `amend.keepMessage`, `amend.resetDate`, `amend.resetAuthor`, `amend.only`, `amend.pushAfter` |
| **Checkout**    | `checkout.dirty`                                                                             |
| **Create Branch** | `createBranch.checkout`, `createBranch.publish`                                              |
| **Create Tag**  | `createTag.push`                                                                             |
| **Cherry-pick** | `cherryPick.noCommit`, `cherryPick.pushAfter`                                                |
| **Revert**      | `revert.noCommit`, `revert.pushAfter`                                                        |
| **Reset**       | `reset.mode`                                                                                 |
| **Stash**       | `stashSave.includeUntracked`, `stashSave.keepIndex`                                          |
| **Delete Branch** | `deleteBranch.force`, `deleteBranch.deleteRemote`                                            |
| **Delete Tag**  | `deleteTag.deleteRemote`                                                                     |
| **Remove Worktree** | `removeWorktree.deleteBranch`                                                                |

</details>

---

## Requirements

- VS Code 1.86.0 or later, or Orca 1.4.318 or later
- Git installed and available in PATH (or, in VS Code, configured via the `git.path` setting) - Git Graph+ shows a guidance message if it can't be found
- Conflict prediction needs Git 2.38 or later

## Acknowledgements

- UI/UX ideas from [Git Graph](https://github.com/mhutchie/vscode-git-graph), [Fork](https://git-fork.com/), and [SourceGit](https://github.com/sourcegit-scm/sourcegit)
- This project does not use any code from [Git Graph](https://github.com/mhutchie/vscode-git-graph). All code has been written from scratch.
- Extension icon from [VS Code Codicons](https://github.com/microsoft/vscode-codicons), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Default file icons from [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme), licensed under [MIT](https://github.com/material-extensions/vscode-material-icon-theme/blob/main/LICENSE)

## Changelog

See [CHANGELOG.md](https://github.com/the0807/git-graph-plus/blob/1675c2c674607a57a20ac28b24ddde4656275a3a/CHANGELOG.md) for release history.

## License

[Apache-2.0](https://github.com/the0807/git-graph-plus/blob/1675c2c674607a57a20ac28b24ddde4656275a3a/LICENSE)
