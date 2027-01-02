# Changelog

## 2.3.0 (2027-01-02)

### New Features
- **Job Diagram** - A pipeline run shows its jobs as cards, with lines for what waits for what. Click a job for its log in a panel below the diagram.
- **Earlier Attempts** - A rerun says which attempt it is, and earlier ones can be opened with their jobs and logs. On GitLab, a retried job lists its earlier attempts.
- **Manual GitLab Jobs** - Start a manual job from Pipelines. A job that is held says what it waits for.
- **Pipelines of a Commit** - When a commit has several pipelines, its menu lets you pick which one to open.
- **Column Widths** - Drag the line before the author, SHA or date column to resize it, and double-click it to fit the column again. (#146)
- **Committer Date** - Set `gitGraphPlus.dateSource` to `committer` to show when commits were last rewritten, as on GitHub. Not in Orca. (#147)
- **Pull in Another Worktree** - Pull the branch of another worktree from the sidebar without opening it (fast-forward only).
- **Paired Servers in Orca** - Workspaces on a paired Orca server work through a command that opens a shell there, which the sidebar panel asks for once. (#155)

### Improvements
- **Commit Details** - The committer always shows next to the author, and the signature has its own row that says when it is unverified or invalid.
- **Push and Pull Motion** - The dots go one after another, and badges move and fill as branches meet, gain an upstream or lose it.
- **Warnings** - Dialogs mark in red what would be lost.
- **GitLab Stages** - The stages of a pipeline are set apart.

### Performance
- **Large Repositories** - Much less is sent to the graph. With 100,000 commits loaded, the commits take 15.5 MB instead of 45, and a refresh after one new commit sends under 1 KB of them.
- **Scrolling** - Only the rows that come into view are drawn.
- **Long Diffs** - A diff is colored only as far as it is drawn, and what both sides share is colored once.
- **In the Background** - A hidden graph waits until it is shown to refresh, and other worktrees, pull requests and pipelines are checked less often while you are in another app.
- **Servers in Orca** - A server is asked less while nothing changes.
- **Markdown Messages** - A commit message with thousands of blank lines no longer takes seconds to show.

### Bug Fixes
- **Deleting a Branch** - When git refuses to delete an unmerged branch, its worktree and the uncommitted changes in it are kept.
- **Fast-Forward** - Fast-forwarding a branch no longer deletes other local branches when `fetch.prune` is on.
- **Shared Upstreams** - Several local branches that track one remote branch are handled on checkout, push, fast-forward and delete. Pushing a branch whose upstream has another name keeps that upstream.
- **Checkout** - Checking out the remote branch of the current branch with local changes stays on the branch.
- **Push** - The commits to push are listed even when a local branch is named like the remote one (`origin/main`).
- **Squash** - Squashing with uncommitted changes offers to stash them instead of failing.
- **Detached HEAD** - Its commits show when only local branches are listed.
- **Uncommitted Changes** - Their counts update when a merge starts or is aborted.
- **Conflicts** - A resolved conflict no longer comes back from a late read.
- **Stashes and Staging** - Removing several stashes, or staging, in quick succession runs one at a time.
- **Bisect** - A bisect that was only started in a terminal shows.
- **LFS** - Clicking a commit no longer changes the config of a repository without LFS files.
- **git-svn Branches** - Remote branches without a remote are no longer listed as local.
- **Remote Addresses** - Editing a remote keeps an address shortened with `insteadOf`.
- **User Name and Email** - They can be saved when the config sets them more than once.
- **Error Messages** - git's error shows instead of a warning before it.
- **Reflog** - Messages with an address in them are no longer cut.
- **Compare with Working Tree** - Previewing a file opens the one in the working tree, not the older commit's.
- **Pipelines** - The filters and the picked job stay when you switch views, and opening the tab doesn't ask again each time.
- **Pull Request Icons** - The message no longer jumps when a badge gets its icon or moves on a pull.
- **Servers in Orca** - A server choice no longer reaches another workspace, and can be changed when the folder has no repository. The panel says why a connection failed. (#150, #151, #157)
- **Graph Tab in Orca** - It opens from a view file written by another computer or by Orca on the server, and for worktrees of a server that Orca runs on. (#153, #156)
- **Starting in Orca** - The plugin starts when Orca can't read what was saved, and finds WSL workspaces in Orca 1.4.328.

## 2.2.0 (2026-12-31)

### New Features
- **Pull Requests on Branches** - The badge of a branch shows its pull or merge request as open, draft, merged or closed, and marks conflicts and requested changes. The tooltip has its number, title and pipeline result, and the branch's menu opens it. Works with GitHub and GitLab. Turn it off with `gitGraphPlus.showPullRequests` (always on in Orca). (#143)
- **Folded Badges** - Badges that leave no room for the commit title fold into a count such as `+3`. Hover or click the count to see them in a card, where checkout, the menu and drag and drop work as usual. (#143)
- **Lines Added and Deleted** - The commit details show the lines added and deleted, in total and for the open file. A button in the file list shows them for each file. (#145)
- **Message Body in the Graph** - With `gitGraphPlus.showCommitBody` on, the start of a commit's message body follows its subject where there is room. Off by default, and not in Orca. (#143)
- **Follow Messages** - A wide graph moves sideways as you scroll, so the commit messages stay in view. The pin button in the search bar turns this off.
- **Tags on a Remote** - A tag that is on a remote has a cloud on its badge, and its tooltip names the remote. (#143)
- **Invalid Signatures** - The signature icon tells an invalid signature from one that can't be verified.

### Improvements
- **Uncommitted Changes** - Their row shows a name and the number of files, with the branch, the kinds of changes and the folder in a hover card. It also says when another worktree is rebasing or detached. (#143)
- **Remote Branches** - With only one remote, badges and dialogs leave out its name: `fix` with a cloud instead of `origin/fix`. (#143)
- **Relative Times** - Times read `3h ago` everywhere, with the full date after them where both are shown. (#143)
- **Graph Columns** - The author, SHA and date columns take less room, so messages get more.
- **Readability** - Texts use the editor's text color and are dimmed less.
- **Graph Lines** - Lines close the gaps left by ended branches sooner, so branches that run side by side stay close.

### Performance
- **Large Repositories** - More commits load at a time, and earlier, and only the lines on screen are drawn, so scrolling fast rarely has to wait.

### Bug Fixes
- **Checkout** - Double-clicking a commit no longer offers branches that are checked out in other worktrees.
- **Loading** - The graph no longer keeps loading when the refresh after a checkout fails, or when another refresh replaced a load.
- **Graph Rows** - The texts, badges and dot of a row line up.
- **Dialog Icons** - The Merge and Rebase dialogs show a remote branch and a tag with their own icons.

## 2.1.0 (2026-12-29)

### New Features
- **Changes in Worktrees** - The graph shows the uncommitted changes of your other worktrees, each above the commit it has checked out. Click a row to see its staged and unstaged files with their diffs, or double-click it to open the worktree. Turn it off with `gitGraphPlus.showWorktreeChanges` (always on in Orca). (#142)
- **Uncommitted Changes Stay in View** - Their row stays at the top of the graph while you scroll.
- **Jump to HEAD from the Branch Name** - The repository and the current branch share one box at the top left. Click the branch to go to HEAD from any view. It is highlighted while HEAD is out of view, and replaces the button beside the search box.
- **Long Commit Lists in Dialogs** - A dialog says how many commits there are and loads 50 more as you scroll.
- **Reset the Panel Height** - Double-click the handle above the commit details to give the panel its default height.

### Improvements
- **Checkout** - The badge of a branch or tag shows a spinner while its checkout takes a while, and badges no longer run into each other when the current branch changes.
- **Markdown Messages** - The hover card of a commit shows Markdown too, code blocks are highlighted, and wide tables scroll. The Markdown switch is beside the commit title.
- **Menus** - Rows are a little higher, and icons, lines and arrows look the same in every menu.
- **New Names in Dialogs** - The badge of a new branch, tag or worktree says what is being made until you type a name.
- **File List** - The status letters and LFS badges are lighter, and a changed file type (T) has a color and a tooltip.

### Bug Fixes
- **Main Worktree** - With a linked worktree open, checking out the branch of the main one says where it is in use instead of failing. Branches of other worktrees are marked, the main one's with a house.
- **Markdown Messages** - A message with thousands of unclosed marks (`*`, `_`) no longer freezes the view for seconds, and paths like `src/**/lib/**` keep their stars.
- **Graph Lines** - Lines are no longer drawn one row off for a moment when a row above the view goes away.
- **Narrow Graph** - Dates no longer show beside the header in a very narrow view.

## 2.0.3 (2026-12-28)

### Performance
- **Large Graphs** - Graphs with tens of thousands of loaded commits and many parallel branches are laid out about 3 times faster.
- **Changed Words in Diffs** - The changed words of a large rewrite are found 2 to 4 times faster, so opening its diff stutters less.

## 2.0.2 (2026-12-28)

### New Features
- **Auto Fetch in Orca** - The plugin fetches the current branch's remote every 3 minutes while the graph is in view, and removes remote-tracking branches deleted there. Change it with **Auto Fetch** and **Auto Fetch Period** in the plugin settings.
- **Commits a Delete Loses** - Deleting a branch lists the commits only that branch has.
- **Rebase and Open Worktree** - The sidebar's branch menu can rebase onto a branch, and open the worktree a branch is checked out in.
- **Pipeline in the Browser** - A commit's menu opens its pipeline on GitHub or GitLab.

### Improvements
- **Shorter Menus** - Copying, autosquash commits, the pipeline and folding merges are submenus of the commit menu. The menus of branches, tags, stashes and remotes follow one order in the graph and the sidebar.
- **Order of Badges** - The default branch comes first and the rest follow by name, in the graph, the details, the menus and the sidebar.
- **Checkout Motion** - A branch's badge fills with its color as it is checked out.
- **Predicted Conflicts** - A click keeps the list open, and its files have icons.
- **Commit Details** - A line sets the title apart from the message, and references look as they do in the graph.
- **Pipeline Icons** - Status icons have one size everywhere. Waiting is gray and running is orange.
- **Fonts** - The editor's font is used only for code, hashes and commit messages.
- **Tooltips** - Tooltips are shorter, and hover cards show after the same half second.

### Performance
- **Checkout** - The graph shows a checkout at once, before it reads the log again.

### Bug Fixes
- **Graph Flicker** - The graph no longer flashes or shifts slightly when it changes.
- **Go to HEAD** - The button works when HEAD isn't among the loaded commits.
- **Commit Details** - Another commit shows at once instead of fading in, and clicking the uncommitted row keeps the panel open.
- **Markdown Messages** - The subject shows as the title in Markdown too, and code has its background.
- **Dialogs** - Options stay in place when a warning appears.
- **Pipeline Card** - The hover card stays away while a menu is open.
- **High Contrast** - The first graph color is blue instead of red.

## 2.0.1 (2026-12-28)

### Improvements
- **Commit Details** - Selecting another commit fades in its details, file list and file count.
- **Reflog Filters** - The dangling commits toggle and the branch filter are in the same places as in the graph's search bar.

### Bug Fixes
- **Commit Details Tab** - Selecting another commit keeps the tab you are on, so you can go through the changes of one commit after another. `gitGraphPlus.commitDetails.defaultTab` now applies when the panel opens.
- **Badge Alignment** - The icon and the name in branch, tag and commit badges are centered. On Windows the icon sat too high and the name too low.

## 2.0.0 (2026-12-28)

### New Features
- **New Look** - The graph, toolbar, menus, dialogs, commit details, Pipelines, Reflog and Statistics are redrawn with one set of sizes, colors and corners. This includes Orca's sidebar panel.
- **Branch Badges** - Every badge shows an icon for its kind on its branch's color, and the current branch is filled with the color. A branch and its remote branch on the same commit share one badge.
- **Status Bar** - Conflicts, paused rebases, bisect and errors show in a slim bar under the toolbar. During a conflict it lists the files that are left, with how many are resolved.
- **Text Size** - The interface grows or shrinks slightly with `editor.fontSize`. Diffs still use the editor's exact font size.

### Improvements
- **Light Theme Colors** - The default graph colors are darker on light themes, and status colors are easier to read on light and dark ones.
- **Publish Button** - The push button says that it publishes the branch when the branch isn't on a remote yet.
- **Switching Repositories** - The content of the other repository fades in, without anything moving over from the one before.
- **Pipelines** - A running GitHub pipeline says that jobs that depend on others appear once those finish. Skipped jobs no longer show a time.
- **Search in Reflog** - Ctrl/Cmd+F also focuses the search field of the Reflog view.
- **Long Menus** - A menu taller than the window scrolls.
- **Tooltips** - A tooltip closes when you click or scroll, and no longer covers an open menu.

### Bug Fixes
- **Rerun GitLab Jobs** - A job that ran again stays in its stage instead of moving to the end of the list.

### Removed
- **Badge Bar Thickness** - `gitGraphPlus.branchBadgeBarThickness` is gone, as badges no longer have a color bar.

## 1.3.3 (2026-12-27)

### Improvements
- **Back to the Same View** - The graph tab comes back with the view, selected commit, scroll position and details panel height you left. This works in Orca 1.4.324 or later after switching tabs, and in VS Code after a window reload.
- **Dialogs** - Every dialog opens with the same motion and at its full size, and grows or shrinks smoothly when its content changes.
- **Icons and Avatars** - Pipeline icons, signature icons and avatars that load late fade in.
- **Publish Icon** - The toolbar's publish icon is the same size as the others.

### Bug Fixes
- **Pipeline Errors** - A job that passed no longer shows the errors it only printed in its log.
- **Orca Command Line Tool** - The plugin uses the path that Orca 1.4.324 or later gives for its command line tool.

## 1.3.2 (2026-12-27)

### New Features
- **Animations** - The graph moves to its new shape after a commit, rebase, fold or filter, so you can see what changed. Dialogs, menus, panels, tabs, diffs and lists open, close and change with a short motion too. Turn it off with `gitGraphPlus.animations` or your system's reduced motion setting.
- **Search All Pipelines** - Find pipelines by branch, tag, commit title or hash, and filter by several branches, tags and pull requests at once, among all of the remote's runs and not just the loaded ones.
- **Pick the Remote for Tags** - Creating, pushing or deleting a tag goes to the remote you pick, or to all of them. Before, a new tag always went to every remote. When the remote doesn't have the tag's commit yet, the dialog warns you and can push the commits first. (#141)
- **Push up to Here on Any Branch** - Push up to a commit of a branch that isn't checked out.
- **Edit the Merge Message** - Edit the commit message of a `--no-ff` merge before merging. (#140)
- **Merge Mode for Dragged Branches** - `gitGraphPlus.defaults.dragMerge.mode` sets how a branch dropped on another is merged, and the drop menu shows it.
- **Select Lines Side by Side** - Select diff lines in the side-by-side view too, and add or remove single lines with Ctrl/Cmd+click.

### Improvements
- **Long Diffs** - A diff of any length opens in full at once, without Show Full Diff.
- **Graph Position** - The graph stays on screen while another filter loads, and the rows in view stay in place when commits come or go above them.
- **Highlighted HEAD** - HEAD's row is highlighted for a moment after a jump, merge, cherry-pick, revert or amend.
- **Interactive Rebase** - A dragged row follows the pointer, and the others slide to their new places.
- **Pipelines** - The job list can be resized, and hovering a commit hash previews the commit.
- **Diff States** - The diff viewer says when a diff is loading or couldn't be read, and its hunk headers and buttons are easier to read.
- **Copy Path** - Copying a path tells you when the file isn't in the working tree.

### Performance
- **Pipelines** - The latest runs show up sooner.
- **Startup** - The graph tab is restored without waiting for VS Code's built-in Git extension.

### Bug Fixes
- **Scroll Position** - The graph no longer goes back to the top after switching tabs or opening the details panel in full.
- **Simplify** - More commits load when the simplified graph is too short to scroll.
- **Squash Merge** - An edited message is kept after a conflict or a failed commit.
- **Pipelines** - The selected job stays selected when it ends or another one fails, and the job list no longer jumps when a log arrives.
- **Parent Preview** - The hover card of a parent commit appears next to its hash.
- **Filter Menus** - Filter menus open at their button, and names that are cut off show in full on hover.

## 1.3.1 (2026-12-26)

### New Features
- **Fetch All Tags** - Fetch gets every tag, also those on commits that no branch has. When a tag differs from the remote's, you can pick whether to replace yours.
- **New Tag** - The toolbar's branch menu creates a tag on the current commit.
- **Remote Addresses** - Remote dropdowns show each remote's address beside its name, and tooltips give the full one. Passwords and access tokens in it are hidden.

### Improvements
- **Branch Button** - The toolbar's branch button opens its menu directly, without a separate arrow.

### Bug Fixes
- **Pipelines** - The running time on the graph's hover card keeps counting.

## 1.3.0 (2026-12-26)

### New Features
- **Pinned Branches** - Keep branches such as `main` and `develop` in the leftmost lanes, however old their last commit is. Pin, unpin and reorder them from a branch's menu; each repository remembers its own.
- **Undo Last Action** - Take back the last commit, amend, merge, rebase, reset or checkout from the toolbar menu, after seeing what will change. Uncommitted changes are kept.
- **Clean Up Branches** - Lists merged branches and those whose upstream is gone, with their last commit and whether commits would be lost, and deletes the ones you pick.
- **File History** - Pick File History in a changed file's menu to mark the commits that changed it in the graph, across renames, and step through them.
- **Search the Whole History** - The search box also finds commits that aren't loaded yet.
- **Create Pull Request** - A branch's menu opens the page of your Git host that creates a pull request, or a merge request on GitLab.
- **Push Any Branch** - Push a local branch from its menu without checking it out. Push up to Here also works on a branch without an upstream.
- **Rerun or Cancel a Single Job** - Pick the whole pipeline or just one job. Canceling one job works on GitLab only, as GitHub has no way to do it.
- **Public GitLab Projects** - Pipelines of public projects are shown without a login.
- **Select a Range of Files** - Shift+click selects a range of changed files.

### Improvements
- **Toolbar Menu** - Settings, Refresh and the less used actions are in one menu.
- **Jump to Older Commits** - Going to a search result or a parent loads the graph down to that commit when it is within the first 10,000, instead of opening a separate view.
- **Narrow Panels** - The toolbar, search fields, menus, reflog and diffs fit a narrow panel without overlapping or being cut off.
- **Dialogs** - Buttons and warnings stay in view while a tall dialog scrolls.
- **Branch and Tag Menus** - The most used actions come first and Delete last, in the same order in the graph and the sidebar.
- **Fewer Settings** - Removed `showAvatars` (use `avatars`), `loadMoreCommitCount`, `dateFormat`, `defaults.checkoutRemote.dirty` and `defaults.removeWorktree.forceDeleteBranch`. An empty `dateFormatPattern` now means the format of your locale, and checking out a remote branch follows `defaults.checkout.dirty`.

### Bug Fixes
- **Push** - A branch that tracks another local branch is pushed to the remote. Before, the push moved that local branch and was reported as done, with nothing sent.
- **Pipelines** - Runs started by a push from outside the extension show up, and the graph says when the host takes no more requests.
- **Links** - Links with encoded characters such as `&` or `/` open the right page.
- **Set Upstream** - The main remote is preselected instead of the first one in the list.
- **Diffs** - Long lines are highlighted to their end on a busy machine.
- **Repositories** - Repositories whose folder name ends in a space are found.

## 1.2.0 (2026-12-25)

### New Features
- **Pipelines** - The graph shows the GitHub Actions or GitLab CI status of each commit, and a new Pipelines view lists the runs with their jobs, steps and logs. Search and filter them, tell pull requests apart, and rerun or cancel a run where you have write access. It uses a login you already have: VS Code's GitHub account, `gh`, `glab` or the one Git has saved. Open a commit's pipeline from its icon or its context menu. `gitGraphPlus.showPipelineStatus` turns the status in the graph off.
- **WSL in Orca** - The Orca plugin opens workspaces in WSL, with nothing to set up.
- **Commit Links on More Hosts** - Issue and pull request references are linked on Bitbucket (also Data Center), Azure DevOps, Gitea, Forgejo and Gitee too. `gitGraphPlus.repoLinkRemote` picks the remote they open, such as `upstream` in a fork.
- **Pick the Remote** - Publishing a new branch and setting up Git Flow let you choose the remote when there are several.
- **External Diff for Comparisons** - Files in a comparison of commits open in your external diff tool too. (#138)

### Improvements
- **Remotes Not Called origin** - Actions preselect the remote your branch tracks or Git is configured with, and links, the default branch and Git Flow work without an `origin`.
- **Sign-in Hints** - A failed login suggests `gh auth login` only for GitHub remotes, and `glab auth login` for GitLab ones.
- **Long Branch Lists** - Long branch lists in dialogs are limited and have a search box.
- **Signature Icons** - Signature icons line up at the end of the author column.
- **Keyboard** - Arrow keys work in the toolbar menus, and every group of option cards can be reached with Tab.
- **Translations** - Timeout, remote URL and Git Flow errors are translated.
- **Orca** - Diffs use the font of Orca's editor, setting choices have readable names, and the sidebar panel has the extension's icon.

### Performance
- **Large Selections** - Selecting a range of 100,000 commits takes a few milliseconds instead of a noticeable pause.
- **Dialogs** - The upstream and worktree dialogs open quickly with thousands of branches.

### Bug Fixes
- **Autostash Conflicts** - When restoring autostashed changes conflicts after a merge or continue, the conflict is shown instead of a success message.
- **Interactive Rebase** - Cancelling while local changes are being checked no longer starts the rebase anyway.
- **Bisect** - A double click on Good, Bad or Skip no longer marks the next commit too.
- **Commit Messages** - Lines that start with `#` are kept when amending, rewording or squash merging.
- **Switching Repositories** - A sidebar command stays on the repository it started on, and a dialog no longer opens on another one after a quick switch.
- **Diffs** - Opening another file no longer shows the previous file's lines, changes far down a long file are highlighted, and a renamed file opens in the external diff tool against its old path.
- **Refresh** - Refreshing the graph keeps the scroll position, and toggling Simplify meanwhile keeps the uncommitted changes row.
- **Remote URL** - A URL you are editing is kept when Git refuses it.
- **Orca** - Orca's CLI is found in more setups, a failed server connection is closed, and the sidebar no longer shows rows of another machine.

## 1.1.1 (2026-12-22)

### Improvements
- **Smaller Orca plugin** - Installing the plugin in Orca now takes about 9 MB instead of 35 MB.

## 1.1.0 (2026-12-22)

### New Features
- **Orca** - Git Graph+ is now also a plugin for [Orca](https://github.com/stablyai/orca): the graph in a tab, the sidebar views in a panel, and SSH workspaces. The README lists what differs from VS Code.
- **Current Branch Filter** - The branch filter has a **Current** option that shows the checked-out branch and follows it when you switch to another one. (#137)
- **Preview** - Right-click a Markdown file in a commit to preview it as of that commit. Other files, except HTML, can be previewed when an installed extension adds an optional viewer for them.

### Improvements
- **Diff Line Numbers** - Added and removed colors and the hatching of missing lines no longer run into the line numbers.
- **Graph Dots** - The dots of commits not pushed yet or only on the remote are drawn at full strength.
- **Pull Count** - The number of commits to pull has a neutral badge color instead of a warning color.
- **Dialogs** - Backgrounds that stood out from the dialog are gone.

### Bug Fixes
- **Same Names** - When a branch and a tag share a name, merging, rebasing and creating a branch or worktree use the one you picked.
- **Stashes** - Applying, popping, dropping or restoring from a stash always acts on the one you chose, even if another was added or removed meanwhile.
- **Switching Repositories** - An operation finishes in the repository it was started in when the view moves to another one, and an open dialog closes instead of acting on the new one.
- **Interactive Rebase** - If the commits changed while the list was open, the rebase is refused instead of dropping the new ones.
- **Squash Merge** - Staged changes are no longer taken into the squash commit, and it works when `merge.ff` is set to `false` or `only`.
- **Squash Messages** - A `squash!`, `fixup!` or `amend!` subject is left out of the combined message, as git does.
- **Copied Files** - The diff of a copied file, and undoing its changes, no longer mixes in changes to the original.
- **Check Marks** - Check marks stay visible in themes with a pale button color.
- **Reveal in File Explorer** - A message says when the file isn't in the working tree, instead of nothing happening.

## 1.0.1 (2026-12-22)

### Bug Fixes
- **Interactive Rebase** - A squash or fixup right after a dropped commit folds into the last commit that is kept, and can no longer rewrite the commit the rebase starts from.
- **Local Changes** - Changes stashed for a checkout are put back when the checkout fails, and checking out a remote branch from the sidebar asks what to do with them, as the graph does.
- **Conflict Banner** - Conflicts of your own local changes, such as after applying a stash or a checkout that keeps changes, stay on the banner until they are resolved.
- **Abort** - Aborting a paused rebase, cherry-pick or revert asks for confirmation first.
- **Long Commands** - Git commands that change the repository get at least 10 minutes, instead of being stopped after the 60-second default.
- **Refresh After a Failure** - The graph is refreshed when an operation fails part way, such as a pull that fails after the checkout.
- **Conflict Prediction** - On Git 2.40 to 2.44, a rebase of commits that build on each other is no longer predicted to conflict when it would not.
- **Bisect** - The uncommitted changes row can no longer be picked as the good commit, and Enter or Space picks a commit.
- **Tag Messages** - Lines that start with `#` are kept.
- **Diffs** - The first commit's files show under `log.showRoot=false`, and a changed symlink shows the path it holds instead of the file it leads to.
- **Syntax Colors** - Diffs use the high-contrast theme's colors when the operating system turned high contrast on, and highlighting is retried after a failed start.
- **Reflog** - A reflog that could not be read says so instead of looking empty.
- **Search** - Enter right after editing the search text searches for the new text.
- **Graph Colors** - A merge line has the color of the branch line it joins.
- **Remotes** - Enter adds the remote from the name field too.

## 1.0.0 (2026-12-20)

### New Features
- **git-flow-next** - Git Flow now runs on [git-flow-next](https://git-flow.sh) instead of the older git-flow (AVH). If it is missing, the branch menu offers to install it with Homebrew, winget or Scoop, showing the command first, or opens its download page. Repositories set up with the older git-flow keep their branch names and prefixes.
- **GitHub Flow and GitLab Flow** - Both can be set up and used besides Git Flow. A redesigned setup dialog explains each workflow, lets you name its branches and prefixes, and says which branches will be created.
- **Every Branch Type** - Bugfix, support and your own custom branch types can be started and finished, besides feature, release and hotfix.
- **Flow Branches from the Graph** - Start and finish flow branches from a commit's context menu, where they apply. The toolbar menu has the same two submenus.

### Improvements
- **Accessibility** - The commit list is read as a grid, its ref badges and the panel dividers work from the keyboard, and errors are announced.
- **Lean Sync and Lean Finish** - Hidden in repositories set up for a workflow, where they would bypass it.
- **Commit Details** - The clicked commit scrolls into view when the details panel would cover it.

### Bug Fixes
- **Push Target** - A push goes to the remote git is configured to push to (`remote.pushDefault`, `branch.<name>.pushRemote`), not always the upstream's, and a failed sign-in names that remote.
- **Cherry-Pick and Revert** - Several commits in progress stay in progress after a manual commit, and one with nothing left to commit can be finished.
- **Conflict Messages** - Git's conflict comments no longer end up in merge and squash messages.
- **Undoing Changes** - Undoing a commit's change works on binary files and ignores `apply.whitespace`.
- **Merge Commits as Patches** - Saving a merge commit as a patch exports that commit instead of the one before it.
- **Tags** - Tags are listed under `column.ui=always`, and a lightweight tag can be created under `tag.gpgSign`.
- **Git Settings** - Submodule pointer changes show whatever `diff.submodule` says, and commit text is read correctly whatever `i18n.logOutputEncoding` says.
- **Reftable Repositories** - The graph refreshes on ref changes in repositories that use reftable, the planned default of Git 3.0.
- **Diffs** - Tabs are as wide as in the editor, and a file that does not end with a newline says so.
- **High-Contrast Light** - The light styles and syntax colors are used in high-contrast light themes.
- **Dialogs and Search** - Dragging a text selection out of a dialog no longer closes it, and the Enter that ends Korean, Japanese or Chinese input no longer runs the search.
- **Smaller Fixes** - A remote named `local` is told from the local branches in the filter, remote URLs like `host:path` without a user get their links, Markdown table columns are aligned as written, and the abort dialog names the operation in your language.

## 0.9.5 (2026-12-19)

### New Features
- **Statistics Period** - The Stats view counts the past month, the past year or all time.
- **Reflog Entries by Mouse** - Clicking a reflog entry selects and highlights it, and a double-click shows its commit in the graph, as Enter does.
- **Reflog Branch Search** - The reflog's branch filter has a search box, and a long list is capped like the graph's.
- **Font Styles in Diffs** - Diffs show the bold, italic, underline and strikethrough of your color theme, not only its colors.

### Improvements
- **Stats Layout** - The Stats view fills the panel, with contributors and the heatmap side by side when it is wide and stacked when it is narrow. The note about the author's local time is now a tooltip.

### Performance
- **Stats Tab** - Coming back to the Stats tab shows the last numbers at once and refreshes them in the background.

### Bug Fixes
- **Markdown Diffs** - Markdown after an HTML block such as `<p>...</p>` keeps its highlighting instead of turning plain to the end of the file.
- **Reflog Times** - The elapsed column fits its text, so times like "10mo ago" are no longer cut off.
- **Small Shares in Stats** - A contributor with a tiny share shows `<1%` instead of `0%`, and a repository without commits says so instead of drawing empty charts.

## 0.9.4 (2026-12-19)

### New Features
- **Graph Color Schemes** - `gitGraphPlus.graphColorScheme` picks the colors of graph rails, modal pills and tag/worktree badges: the default palette, a high-contrast one, or a colorblind-friendly one that reads in both light and dark themes. `gitGraphPlus.graphColors` still replaces the rail palette with your own.

### Improvements
- **Accessibility** - Reflog entries can be reached and opened from the keyboard, modal dropdowns open and move with the arrow keys and are announced as listboxes, the image swipe divider works as a slider, and the predicted-conflict list opens with Enter or Space.
- **Safer Destructive Actions** - Discarding local changes, a `--force` push and an overwriting stash restore use danger buttons that Enter doesn't press, as deletes and `reset --hard` do.
- **Branch and Tag Name Checks** - Add Worktree, Checkout Remote and Rename check new branch names as Create Branch does, and a name that differs from an existing branch or tag only in case, or clashes with one as a folder, is refused.
- **Commit Details** - Larger author and committer avatars, emails and dates sized to sit closer to the rows below, and ref badge icons aligned as in the graph.
- **Translations** - Korean and Chinese wording made consistent for stash, worktree, remote, reset and conflict messages.

### Performance
- **Faster Multi-Commit Diffs** - A file opened across a multi-commit selection is read with one `git log -p` instead of several git calls per commit.
- **Fewer Ref Reads** - The sidebar reuses the refs the graph panel just read instead of reading every ref again, and repo discovery is cached per set of folders.
- **Lighter Graph Rendering** - Scrolling, search, selection, the branch filter, the file tree and date formatting do less work per row and per event in large repositories.
- **Large Diffs** - UTF-8 detection no longer throws once per line on a large legacy-encoded diff.

### Bug Fixes
- **Filters Kept on Load More** - Loading more commits keeps the branch and remote filters (#136).
- **Conflicts from the Terminal** - A merge or rebase stopped at conflicts in the terminal shows its conflict banner when the panel opens, refreshes or switches repository, and the previous repository's banner is dropped.
- **New Repositories and Orphan Branches** - A repository with an unborn HEAD shows its other branches instead of failing with "bad revision 'HEAD'".
- **Squash Merge with Nothing to Bring In** - An already merged branch no longer fails on an empty commit; it says so and still deletes the source if asked.
- **Fast-Forward with Stashed Changes** - When the fast-forward fails, the changes are popped back on the branch they were made on.
- **Checkout** - The checkout modal opens on the branch asked for, never offers a detached `HEAD`, lets one of several remote branches be picked, and offers a fast-forward only after local changes are settled.
- **Fetch from the Sidebar** - Fetching from the sidebar or the command palette behaves like the toolbar instead of opening the modal on a made-up `origin`.
- **Repository Switching** - The sidebar's repository is kept during a workspace scan, a removed folder's repository is dropped, and sidebar commands open their modal or conflicts on the sidebar's repository.
- **Unusual Paths** - Paths with tabs, quotes, backslashes, a leading `-` or ` b/` in their name, and branches named like files, are handled in diffs, reverse patches, predicted conflicts and restores.
- **Conflict Prediction** - A rebase of unrelated histories is predicted instead of always coming back unknown.
- **Diff Tool** - A terminal-only diff tool (vimdiff, nvimdiff, emerge) is no longer launched where it would wait forever; set `diff.guitool` instead.
- **Windows** - A timed-out git command kills its whole process tree, a stash restore of many paths stays under the command-line limit, and worktree names drop Windows-invalid characters.
- **Links** - `!N` is no longer linked to a GitLab merge request on GitHub hosts.
- **Graph and Keyboard** - The Esc that ends a bisect no longer also closes the details panel, a resize or branch drag released outside the webview ends, a commit the graph no longer shows leaves a compare, and Load more ends when its log read fails.
- **Smaller Fixes** - Errors name the git command that failed when it printed no reason, `gitGraphPlus.timeout` is capped at Node's longest timer, the remote `HEAD` ref is left out of branch lists, Markdown no longer reads globs as italics, a stash without a message shows as `stash@{n}`, tag names nested with another tag are refused, and a continue or abort stays pending until it completes.

## 0.9.3 (2026-12-18)

### New Features
- **New Worktree from Any Commit** - "New Worktree" is in every commit's graph menu. On a commit with no branch it starts the worktree from that commit.
- **Reworked Add Worktree** - Add Worktree looks like the other modals and keeps the ref it was opened on. Existing and new branches are picked with cards, and the folder with a Browse button.
- **Upstream Picked from a List** - Set Upstream lists the remote branches to choose from, and offers the branch's own name as a new one.
- **Fuller Sidebar Menus** - Branches in the sidebar get the graph's menu (new worktree, set upstream, remove worktree, copy). Tags get details, merge, push to a chosen remote and copy.
- **Tag Menu in the Graph** - The graph's tag menu adds Checkout and Delete Tag from Remote, as in the sidebar.
- **Safer Tag Pushes** - Pushing a tag asks for confirmation from the graph as from the sidebar, and Push All Tags asks for the remote first.
- **Commit Menu Order** - Checkout, Cherry-pick and Revert sit higher in the commit menu, and Rename stays with the branch actions, apart from Delete.
- **Follow HEAD** - After a rebase or reset, the graph scrolls to the new HEAD.

### Improvements
- **Consistent Modals** - Tag details, fast-forward, Git Flow finish, autosquash preview and other modals share the same layout, button order, corner radii, spacing and message boxes.
- **Safer Destructive Actions** - Enter no longer deletes a branch or tag straight away, a `reset --hard` is marked destructive, and dropping a stash from its badge menu asks first.
- **Translations** - Menu and modal strings left in English are translated. Git terms stay in English in Korean and Chinese and are capitalized consistently in Korean.
- **Sidebar and Editor Icons** - One Open Git Graph+ icon, on the Source Control view and the status bar, and Create Tag / Push All Tags use the same icons as the other views.
- **Accessibility** - The Git Flow flyouts open on keyboard focus, the rebase action menu stays on screen and works by keyboard, filter entries are real toggle buttons, and pressed toggle buttons are announced.

### Performance
- **Faster Graph Navigation** - Arrow keys look up rows in maps built once per graph change, and only the focused row's ref badges are in the tab order.
- **Faster Diffs** - A multi-commit selection lists its files with one `git log`, and a blob too big for the batched read no longer costs a `git show` per side.
- **Lighter Reflog and Details** - The Reflog view skips rows off screen, and a commit's files and diffs are kept unproxied.
- **Fewer Git Calls** - One `git --version` run checks git, git-flow is checked only until found, themes and link rules load once per open, and Stats reloads in the background on a ref change.

### Bug Fixes
- **Graph Stuck on Loading Commits** - Opening the panel could leave the graph on "Loading commits": loading the file icon theme reloaded the webview and dropped the first log.
- **Jump to HEAD** - Jump to HEAD and keyboard navigation now scroll to a row hidden under the bottom edge.
- **Missing Avatars** - A stalled avatar download now times out and falls back to the generated avatar, instead of blocking every other download.
- **Unusual Names and Paths** - Refs are passed as full refs and paths as literal pathspecs, so branches named like tags or files, paths with spaces, glob characters, newlines or a leading `..`, and SHA-256 repositories work. Path comparisons follow case on Linux.
- **Git Edge Cases** - The log is read under `log.showSignature`, remotes with spaces in their URL or a partial clone filter are listed, a rebase stopped at a merge is recognized, a bisect with custom terms is followed, hashes are abbreviated as far as git needs, and an unreadable stash is left out.
- **Push** - A force push with lease adds `--force-if-includes`, a detached HEAD asks for a branch instead of pushing a placeholder, a new tag is pushed only after it was made, and long ref names are shortened cleanly.
- **Rebase and Merge** - Reword applies only to commits the pick made, `--no-autostash` is passed when autostash is off, conflicts are predicted against HEAD, and a squash merge conflict is named as a squash.
- **Git Flow** - Branch and init names are checked before git-flow refuses them, a finish strips only the leading prefix, an empty prefix lists no branches, and the Flow menu shows as loading on every open.
- **Banners and Shortcuts** - Conflict and rebase-pause banners stay up when an unrelated operation completes, Esc no longer resets a bisect after closing something else, view and search shortcuts are ignored while a modal is open, the Enter that ends an IME composition no longer submits, and Ctrl+R refreshes everything Refresh does.
- **Reflog and Search** - Load more stays reachable when a filter hides every entry, a dangling entry is marked, and Enter inside a filter dropdown no longer runs a search.
- **Image Diff and Highlighting** - Swipe and onion skin appear only when both sides have an image, word diffs never split an emoji, and an extension grammar is requested again after a missed answer.
- **Sidebar and Remotes** - A sidebar stash apply that stops at conflicts opens the conflict UI, the add-remote form keeps its values until the remote is added, and the auth-failure terminal opens in the repository.
- **Stale Answers** - Answers that a repository switch or a newer request overtook (LFS, refs, icon theme, Show in Graph) are dropped.
- **Smaller Fixes** - A stash message of only spaces lets git name the stash, Apply and Pop name a stash by its message, a renamed branch is trimmed, Pull says why a branch can't be pulled, the refresh spinner always ends, color dropdowns stay one at a time and on screen, the predicted-conflict popover opens on focus, Stats loads only the top contributors' avatars, the built-in git status watcher is re-attached when a repository reopens, and the auth hint treats any scp-like URL as SSH.

## 0.9.2 (2026-12-17)

### Improvements
- **Rebase and Cherry-Pick Conflict Check** - The conflict check no longer stops at the first 20 commits. It checks every commit for up to 30 seconds and shows "Couldn't check for conflicts" if it runs out of time, instead of a result for only part of the branch. Closing the dialog stops the check.

## 0.9.1 (2026-12-17)

### Improvements
- **Dark Theme Colors** - Dark themes keep the original Material colors for status and action marks (the no-conflict check, Merge/Reset option dots, Reflog dots, rebase badges), which read better there. Light and high-contrast themes keep the theme colors.

### Performance
- **Faster Commit Clicks** - Clicking a commit with one parent no longer reads the stash list, one git call less per click.
- **Quiet Startup Outside a Repository** - In a folder that isn't a git repository, the sidebar no longer runs git on startup only to fail and log warnings.

### Bug Fixes
- **Stale Branches After an Operation** - After a rebase, pull or other longer operation, the graph and sidebar could show the branches and HEAD from before it until the next change. A refresh now always reads the refs afresh.
- **Search After Reload** - An active graph search runs again when the graph refreshes or loads more commits, so its count stays right and newly loaded matches are found.
- **Staged Count** - The staged file count no longer falls back to an older value when two updates arrive out of order.
- **Reflog Input** - The ref and limit the Reflog view asks for are validated, so a value starting with `-` can't reach git as an option.
- **Repository List** - A failed repository scan is now logged in the Git Graph+ output channel instead of being dropped.

## 0.9.0 (2026-12-16)

### New Features
- **Combined Commit Details Layout** - New `gitGraphPlus.commitDetails.layout` setting. `combined` shows a commit's details beside its changed files, with no tabs, and a click opens a file's diff in the editor. The default stays `tabs` (#135).
- **Relative Commit Dates in Details** - The commit details panel shows the relative time after each date, e.g. "(3 days ago)".
- **Create Branch from Stash** - "Create Branch from Stash" in the stash's graph menu and the Stashes sidebar runs `git stash branch`: the branch starts where the stash was made, so the stash applies without conflicts.
- **Commits in Rebase, Push and Reset Modals** - These modals list the commits the operation affects: what a rebase replays, what a push sends, and which commits leave the branch on a reset.
- **Merge Modal Commit List and Squash Message** - The Merge modal lists the incoming commits, and with Squash it offers an editable commit message seeded from them.
- **File Search Across Renames** - Searching by file follows it across renames (`git log --follow`), so commits from before a rename show too.

### Improvements
- **Compact Commit Details Header** - Smaller avatars and tighter spacing, so a commit message of a few lines fits without scrolling (#135).
- **Consistent Modal Fields** - Field titles sit at the same distance above their fields, without trailing colons, and every commit list is labeled.
- **Theme Colors** - Action and status colors come from the current theme, and diff colors stay right after switching themes.

### Performance
- **Fewer Refreshes** - Gitignored file changes, the panel's own operations, working-tree saves and settings changes no longer trigger extra graph or sidebar refreshes.
- **Faster Diffs** - A commit's files and diffs are read in one round of git calls, file text in one `git cat-file --batch`, and a 3+ commit selection loads each file's diffs only when opened.
- **Faster Repository Discovery** - The workspace is scanned once per panel, with parallel git and folder reads capped.
- **Fewer Git Calls** - Git Flow status, stash and reflog reads, remote URLs, LFS locks, signatures and avatars are batched or cached instead of read one at a time.

### Bug Fixes
- **Image Diff in Comparisons** - Comparing two commits, or a commit with the working tree, shows the compared images instead of the index and working tree. A renamed image's before side loads from its old path.
- **Renamed Files** - Diffing and reversing a renamed file uses its old path, so the change no longer shows as a whole new file.
- **Windows** - git runs without flashing a console window, and long path or stash lists stay under the command-line limit.
- **Git-Standard Behavior** - Pull with local changes uses `--autostash`, a squash merge seeds git's own message and can delete its source branch, Push asks which remote to use when there are several, interactive rebase leaves merges out, removing a worktree keeps an unmerged branch unless forced, and stashes restore untracked files.
- **Branches and Tags** - Deleting a branch deletes the remote or upstream branch the modal offered (not a same-named one) and warns when a worktree's local changes would be lost, a tag pushes to every remote even when one fails, rebasing keeps stacked branches moving under `rebase.updateRefs`, and Git Flow runs without pulling first and lists branches checked out in other worktrees.
- **Graph** - Deleted branches drop out of the branch filter, a late refresh no longer shrinks the graph after Load more, ref names with commas and submodule paths with spaces read correctly, and search and stats leave stash and notes commits out.
- **Conflicts** - Rebase conflict prediction matches the commits git replays, a stopped `git am` continues and aborts as `git am`, and a cherry-pick conflict is named in the banner.
- **Stashes** - Double-clicking a stash never checks it out, and stashes on the same commit are drawn newest first.
- **Parent Links** - Clicking a parent SHA scrolls the graph to it and marks the commit it came from.
- **Avatars Offline** - A generated avatar shows when downloading one fails offline.
- **Translations** - The remaining hardcoded strings are localized, git terms stay in English in Chinese, and branch names with `&` or `<` show as typed.
- **Error Reporting** - Failed reads say so instead of showing an empty list or no conflict, and auth hints name the remote that failed.

## 0.8.3 (2026-12-12)

### New Features
- **Double-Click Checkout Settings** - Clicking a commit selects it at once, with no double-click delay. New `gitGraphPlus.doubleClickCheckout.commitRow` and `gitGraphPlus.doubleClickCheckout.refBadge` settings turn double-click checkout on commit rows and branch labels on or off (#134).
- **Scroll While Dragging a Branch** - The mouse wheel works while dragging a branch label onto another, and holding the label near the top or bottom edge scrolls the graph, so a target that is off screen can be reached.
- **Reset Warning** - Resetting to a commit outside the current branch's history warns how many commits will leave the branch (recoverable only from the reflog).

### Improvements
- **Commit Info in Modals** - Cherry-pick, Squash, Revert, Reset, Checkout Commit, Create Branch/Tag, Push up to here, Amend and Fixup/Squash/Amend Commit show each commit's SHA, subject, author and date in one shared list.
- **Interactive Rebase Editor** - Rows match that list and line up, only the commit list scrolls, the move buttons are gone (drag or Shift+↑/↓ to reorder), the selection follows a dragged row, and a one-line message box no longer shows a scrollbar.
- **Consistent Modals** - Badge colors follow one rule (source green, destination blue), modals use one of two widths, and delete modals show what is deleted as a badge.
- **Fewer Pointless Menu Items** - The graph no longer offers actions that would do nothing: cherry-picking or merging commits already in the current branch, reverting commits outside it, checking out or deleting the current branch, or an interactive rebase from HEAD. Double-clicking the HEAD row or the current branch no longer checks out.
- **Local Avatars** - Generated avatars are redrawn on a 10x10 grid with centered faces, more hair styles, sunglasses, beards and more colors.

### Bug Fixes
- **Uncommitted Changes Row** - The graph's uncommitted row refreshes when Source Control sees a change, including repositories inside folders such as `~/build/`.
- **Date Column Width** - The date column fits the rendered dates, so Korean dates and custom patterns with month or weekday names are no longer cut off.
- **Simplify with Expanded Merges** - Under Simplify, an expanded merge keeps its branch visible instead of drawing as a straight line.
- **Avatars without a Gravatar** - New local avatar designs show up at once instead of after the 24-hour cache expires.

## 0.8.2 (2026-12-10)

### New Features
- **Inline Markdown in Graph Subjects** - Commit subjects in the graph render inline Markdown: `code`, bold, italic, strikethrough and http(s) links. Toggle with `gitGraphPlus.renderMarkdownInGraph` (on by default).
- **Character-Level Diff Highlighting** - The diff view marks the changed characters inside modified lines, like VS Code's diff editor.

### Performance
- **Faster Syntax Highlighting** - Diffs are tokenized with the Oniguruma (WebAssembly) regex engine VS Code uses, about 4x faster on large files, with the JavaScript engine as a fallback.
- **No Freezes on Large Files** - Highlighting runs in time slices and only up to the lines shown, so a large file no longer freezes the diff view or holds up the next diff.
- **Responsive Character Highlighting** - Changed-character marks are computed after the diff has painted, and give up on heavily rewritten blocks (showing line colors only, as VS Code does) instead of freezing the view.

## 0.8.1 (2026-12-08)

### New Features
- **Interactive Rebase from Root** - Right-click the root commit of the current branch to interactively rebase from the root (`git rebase -i --root`), so the root itself can be reworded, squashed or dropped. Works in both the GUI editor and classic terminal mode.
- **Uncommitted Changes Warning in Interactive Rebase** - The editor warns about tracked uncommitted changes and offers an `--autostash` option (on by default); with it off, Start is disabled instead of running into a failing rebase. The check updates live as you commit or stash elsewhere.
- **Stash in Multi-Diff Editor** - Right-click a stash in the sidebar or its ref in the graph to open its changes in VS Code's multi-file diff editor, untracked files included.
- **View Stash** - The stash context menu in the sidebar now offers View Stash, which shows the stash in the graph with its changes.
- **Remote Branch Folders** - The Remotes view groups remote branches into folders by `/`, like the Branches view.
- **Self-Hosted Issue Links** - A new `gitGraphPlus.repoLinkHosts` setting maps self-hosted hosts to GitHub or GitLab so `#123` is auto-linked there; remote ports are kept out of web URLs.

### Bug Fixes
- **Menus on Focus Loss** - Menus and dropdowns now close when the webview loses focus.
- **Context Submenus** - Moving the pointer from a menu into its submenu no longer closes the submenu.
- **Keyboard Shortcuts** - Shortcuts (Ctrl+F/R/1/2/3) now work on non-Latin keyboard layouts and with Caps Lock on.
- **Sidebar Painting** - A collapsed sidebar view shows its items as soon as it is expanded, instead of about 2 seconds later.
- **Diff Line Numbers** - Line numbers stay pinned on horizontal scroll, and side-by-side diffs align with the inline view.
- **Binary Files** - Binary files such as images in commit details open in their default editor.
- **Remote Web URLs** - `insteadOf` rewrites are ignored when building remote web URLs.
- **Fetch Refresh** - A fetch that changes nothing no longer triggers a graph refresh.
- **Fetch Errors** - Failed fetches show the real error instead of transfer progress.

## 0.8.0 (2026-12-06)

### New Features
- **Side-by-Side Diff Alignment** - Side-by-side diffs now align unchanged rows across both sides like VS Code, padding the shorter side.
- **Theme-Aware Syntax Highlighting** - Diffs are highlighted with your current color theme and the grammars from your installed language extensions, and the full file content is loaded so highlighting stays correct across hunks.
- **Changed File List** - Commit details show file icons from your icon theme (with a bundled fallback), tree indent guides, a flat list view, sort options, and theme-colored file status; arrow keys move between files and ←/→ fold folders. Single-child folders are compacted and the diff mode is remembered across reopen.
- **External Diff Tool** - Open a changed file in your configured external diff tool.
- **Non-UTF-8 Files** - File content in other encodings is decoded using a configurable fallback encoding.
- **Reflog-Only Commits** - A toggle shows commits reachable only from the reflog, drawn with gray lines and dashed nodes, and a reflog entry can be shown in the graph.
- **Simplify and Collapsible Merges** - A Simplify toggle and collapsible merges tame busy histories; the merge fold menu groups its actions and shows only the ones that apply.
- **Graph Line Style** - A setting switches graph lines between rounded and angular.
- **Date Format** - Choose relative or absolute dates, with a custom format and locale.
- **Avatars** - Avatars can be hidden (names only) or generated locally without network access; remote avatars are fetched once per person in HiDPI and noreply GitHub emails use the GitHub avatar and login.
- **History Auto-Load** - Older history loads automatically as you scroll (on by default).
- **Push up to Here** - Push the current branch only up to a selected commit, including from HEAD.
- **Remotes** - Choose which remote to push to, manage remotes in a dedicated modal, and open a remote in the browser from the toolbar.
- **Git User Details** - View and edit `user.name`/`user.email` in the local or global scope; Manage Remotes and Extension Settings now live in a gear menu.
- **Cherry-Pick** - Single and multi cherry-pick share one modal with a commit list and a sequential conflict check.
- **amend! Commits** - Create `amend!` commits from the commit context menu.
- **Stashes in the Graph** - Clicking a stash opens it in the graph with its changes.
- **Conflict Editor** - Opening a conflicted file respects `git.mergeEditor`.
- **Git Flow Auto Pull** - Git Flow actions pull first so they start from an up-to-date branch.
- **Worktree Location** - New worktrees default to a `<repo>-worktrees` folder.
- **Git Not Found Guidance** - A clear message explains what to do when git can't be found.
- **Smaller Touches** - The author column tooltip shows the email, the commit details panel opens on the Changes tab, and resizing keeps the panel proportion.

### Performance
- **Faster Large Histories** - The commit-graph file is written in the background so large repositories load fast (Git 2.37.2+).
- **Fewer Refreshes** - The extension no longer refreshes in response to its own git commands, and compare diffs load per file.
- **Lazy Work** - Signatures are verified only for visible rows, and syntax highlighting languages are preloaded and loaded on demand.

### Bug Fixes
- **Git Behavior** - Continuing a conflict stages only the conflicted files, aborting a squash keeps unrelated local edits, `.mailmap` is honored, every remote URL form git accepts works, remote names containing `/` resolve, and the push remote follows git's order instead of assuming `origin`.
- **Push** - Renamed branches push to their same-named upstream, `push.default` is respected, and long branch names in the Push dialog are shortened from the front (`new (…/v1.5)`) so the distinguishing end stays visible.
- **Merge Commits** - Merge commits are diffed, cherry-picked, and reverted relative to their first parent.
- **Rebase** - `amend!` commits autosquash like git, matching the oldest target commit and applying the amended message; the Interactive Rebase header shows its branch and commit icons inside the badges like other dialogs.
- **Graph Lines** - Lanes slide left one column per row, so lines no longer bunch up, hook back, or wiggle.
- **Graph History** - The graph loads correctly when a branch name matches a file path.
- **Detached HEAD** - Checking out a commit enters detached HEAD (asking only when there are local changes), and a detached HEAD is included in the graph.
- **Stashes** - Stashes stay hidden until their base commit is loaded; sidebar stash apply/pop/drop act on the clicked stash.
- **Worktree Refresh** - Fixed an endless refresh loop inside a linked worktree.
- **Bisect Banner** - The bisect banner appears for a bisect started outside the extension, and a finished bisect is recognized on Git 2.56+, which reworded the result line.
- **Commit Messages** - Escaped entities display correctly and `<https://...>` autolinks open the real URL; `#N` issue links work on self-hosted GitLab.
- **Commit Details** - Files deleted from the working tree open at the commit, the panel opens only for a loaded commit, and stale selections clear after a refresh.
- **Reflog** - Pinned graphs keep the sort order, signature settings, and loaded history size, and the graph no longer flashes when toggling reflog-only commits.
- **Sidebar** - Clicking a branch or tag shows it in the graph, stash dates are readable, and the missing Delete Remote Branch and tag checkout commands work.
- **Repositories** - Repos are discovered across all workspace folders and match VS Code's Git panel; switching repos updates the header and drops stale responses, and the repo dropdown is scrollable and filterable.
- **Keyboard and Accessibility** - Commit rows show keyboard focus and move with the arrow keys, context menus are keyboard navigable, modals trap and restore focus, toolbar buttons have accessible names with pull/push counts, and reduced motion is respected.
- **Menus and Dropdowns** - Menus close on scroll, wheel, resize, and outside click without swallowing the event, and fit reflog-only commits.
- **Hover Card** - Shows refs, a body preview, and the relative date, and fits narrow panels.
- **Stats** - The heatmap fits narrow panels and shows localized weekdays and counts.
- **Conflicts** - Continue/abort banners wait for git before closing, the resolve button is no longer nested inside the file row, and the search bar stays visible during a conflict.
- **Ref Badges** - Clicking a ref badge no longer selects the commit, and badges are readable in high-contrast light themes.
- **LFS** - No more warnings on lock servers that don't support LFS locking.
- **Git Flow** - Fixed Git Flow status, action errors, and branch/tag styling in the action panel.
- **Localization** - The webview renders in the configured language from the first paint, remaining hardcoded UI strings are translated, and modal descriptions wrap Korean text to the full width.
- **Settings** - Settings apply on the first open of the graph.

## 0.7.3 (2026-06-30)

### Bug Fixes
- **Graph Lane Colors** - When a graph has more concurrent lanes than the 12-color palette, the overflow lanes now keep cycling through the palette instead of all collapsing to the same blue.

## 0.7.2 (2026-06-30)

### New Features
- **Branch Toolbar** - A Fork-style split button on the toolbar creates a branch (or worktree) seeded from the current branch, with Lean Sync (rebase the current branch onto the default branch), Lean Finish (merge it into the default branch), and a nested Git Flow menu.
- **File Path Actions** - Right-click a changed file to reveal it in the OS file explorer, copy its absolute path, or copy its repo-relative path.
- **Classic Interactive Rebase** - A new `gitGraphPlus.interactiveRebase.mode` setting can run `git rebase -i` in an integrated terminal using your own Git editor, instead of the visual modal.
- **Keyboard-Driven Rebase Modal** - The interactive rebase modal is now keyboard-navigable and wider for easier editing.
- **Smarter Range Selection** - Shift-clicking in the graph seeds the range from the current branch tip when nothing is selected yet.

### Bug Fixes
- **Detached HEAD Display** - While detached, rebasing, or bisecting, the toolbar badge and commit-row menus now show the short HEAD SHA (with a commit icon) and the full SHA in the tooltip, instead of git's raw "(no branch, ...)" label.
- **Fixup / Squash Scope** - Fixup and squash actions are now hidden for commits that aren't on the current branch, where they wouldn't apply.
- **Added / Deleted File Diffs** - Opening changes for an added or deleted file now works via an empty-tree fallback instead of failing.
- **Selection Persistence** - The commit selection and row outline are kept while context-menu modals are open.

## 0.7.1 (2026-06-27)

### Performance
- **Leaner Refreshes** - Editing files now triggers a log-only partial refresh instead of reloading branches, tags, remotes, stashes, and worktrees, and the sidebar watcher no longer duplicates the graph panel's refresh work. A redundant full refresh on every file save was also removed (the file watcher already covers it, and refreshing now respects the `autoRefresh` setting).
- **Smoother Graph Scrolling** - Scroll handling is coalesced to one update per frame, removing jank when scrolling large graphs on high-refresh displays.
- **Faster Search** - Search precomputes per-commit text once, so each keystroke no longer rebuilds the entire search haystack.
- **Lighter Diff & Stats Rendering** - The uncommitted staged/unstaged file trees are memoized instead of rebuilt on every interaction, syntax highlighting is bounded to the visible diff, the commit-activity heatmap uses O(1) cell lookups, and HEAD/branch lookups are memoized.

### Bug Fixes
- **Non-ASCII Filenames** - Files with Korean or other non-ASCII names now open their diff correctly instead of showing escaped, unclickable paths, and they are reported correctly in merge/rebase conflict prediction.
- **Uncommitted Image Diff** - Images with uncommitted changes now show a proper before/after comparison instead of "No image".
- **Stash Rename Safety** - If renaming a stash fails partway through, the stash is restored instead of being lost as a dangling commit.
- **Multi-Commit Cherry-Pick** - Cherry-picking three or more selected commits no longer silently fails to dispatch.
- **Interactive Rebase Squash Messages** - Reordering a squash group no longer discards a manually edited combined commit message.
- **Amend Modal Escape** - Pressing Esc to close the Amend modal no longer also clears the current commit/file selection.
- **Reset Modal** - A settings change while the Reset modal is open no longer resets the mode you just selected.
- **Network Timeouts** - Fetch, pull, and push now run on a 10-minute timeout, so a large first fetch or a slow connection is no longer terminated at 60 seconds.
- **Extension Stability** - A patch operation that git rejected early could crash the extension host (EPIPE); this is now handled safely. Diff-panel hover timers and a stale image-decode race when switching files quickly were also cleaned up.
- **File Watcher Accuracy** - Sibling paths like `refspec` or `worktrees-backup` no longer trigger spurious graph refreshes.
- **Sidebar Current Branch** - The sidebar reliably reveals the current branch after a refresh instead of occasionally acting on stale data.
- **File Tree Icons** - Folder and file icons in the file-tree browser render as icons rather than literal text.
- **Markdown Link Safety** - Non-http(s) link schemes in commit messages are no longer placed in the DOM, hardening middle-click and keyboard "open in new tab".
- **Path & Error Handling** - File operations reject Windows absolute paths, deleting a tag reports every failing remote (not just the first), and a timed-out command is no longer double-logged.
- **Graph Rendering** - Trailing branch lines at the bottom of the graph end straight down on their own lane instead of bending sideways.

## 0.7.0 (2026-06-27)

### New Features
- **Markdown Commit Messages** - Commit messages containing Markdown now render formatted in the Commit Details panel. Messages with Markdown default to the rendered view and offer a Markdown/Plain toggle (applied per commit); plain messages stay as-is. Rendering is token-based for XSS safety, and links/images open externally through an http(s) scheme guard.
- **Create Fixup Commit** - A "Create Fixup Commit" context-menu action commits your staged changes as a `fixup!` of the selected commit - no more copying a hash and running `git commit --fixup` by hand. Like Amend, it opens the SCM view to stage first and confirms with a live staged-file count.
- **Create Squash Commit** - A companion "Create Squash Commit" action commits staged changes as a `squash!` of the selected commit, with the generated commit message previewed in the modal.
- **Interactive Rebase Autosquash** - The interactive rebase modal gained an Autosquash toggle. When `fixup!`/`squash!` commits are present it is on by default and arranges them under their targets; turning it off restores the loaded order. The modal stays a preview until "Start Rebase".
- **Multi-Select Interactive Rebase** - Select a contiguous range of commits in the graph and start an interactive rebase straight from the selection menu. It resolves the containing branch, checks it out (offering stash/discard for a dirty tree, or a branch picker when several qualify), then opens the rebase editor.
- **Multi-Commit Comparison Panel** - The multi-select menu now has a "View Changes" / "Hide Changes" toggle that opens a combined diff panel for the selected commits, with Esc closing the panel before clearing the selection.
- **Jump to HEAD** - A location button beside the search box scrolls the graph to the current HEAD commit (emphasized only when HEAD is off-screen), and typing `HEAD` in search now navigates to it.
- **Configurable Commit Counts** - New `gitGraphPlus.initialCommitCount` (default 200) and `gitGraphPlus.loadMoreCommitCount` (default 50) settings control how many commits load on first render and per "Load more commits" click - lower the initial count for faster loads in huge repositories.
- **Open Settings Button** - A gear button at the far right of the toolbar opens VS Code Settings pre-filtered to this extension.

### Improvements
- **Commit Context Menu Regrouped** - Amend and Create Fixup/Squash Commit are now grouped as staged-change edits, Save Patch moved into the Export/Copy group, and Bisect actions merged into the compare/inspect group. The toolbar's right-side icons were also reordered for a clearer layout.

### Bug Fixes
- **Stash Connection** - Stashes whose original branch was rebased or deleted no longer float orphaned in the graph; their base commit is walked back into the main tree so the badge reconnects to history (#52).
- **Markdown-Diff Tools** - The commit parent is now resolved to a full SHA before launching external diff tools, fixing diffs for Markdown-based tools (#51).
- **Commit Details Scrolling** - Commit details stay scrollable on short viewports instead of clipping content.
- **Esc in Diff View** - Pressing Esc now unhighlights expanded folders and deselects the active file as expected.
- **Tooltip Stacking** - Only one tooltip shows when hovering nested elements.

## 0.6.0 (2026-06-25)

### New Features
- **Reverse Changes** - Undo a commit's changes against your working tree straight from the diff viewer: reverse a whole file, a single hunk, or just gutter-selected lines - added and deleted files included - and copy selected diff lines.
- **Commit Message Links** - Issue, PR, and merge-request references in commit messages become clickable links across the Graph, Commit Details, and Reflog views. GitHub/GitLab references are auto-detected from the `origin` remote (`gitGraphPlus.autoDetectRepoLinks`), and you can add your own regex rules (`gitGraphPlus.commitMessageLinks`). Links open in your browser.
- **Commit Graph Keyboard Navigation** - Move the graph selection with the arrow keys; Ctrl/Cmd jumps to the first parent (down) or newest child (up) and remembers the path, so reversing a jump returns you to where you came from.
- **Stash Uncommitted Changes** - The uncommitted-changes node now offers a stash option in its context menu, so you can stash your working changes without leaving the graph.
- **Single-Remote Auto Fetch** - When a repository has only one remote, fetching skips the remote-selection dialog and fetches (with prune) directly, since there is nothing to choose.

### Bug Fixes
- **Markdown & Custom Diff Tools** - The diff viewer now uses the standard `git:` URI scheme, so markdown and other custom diff tools render the diff correctly instead of showing raw content.
- **Reflog SHA Overflow** - A long SHA in the Reflog view is now clipped instead of overflowing and overlapping the adjacent column.
- **Tooltip on Drag** - Tooltips are now dismissed when a native drag starts, instead of lingering over the item being dragged.

## 0.5.5 (2026-06-25)

### New Features
- **Drag to Rebase & Merge** - Drag one branch onto another directly in the graph to rebase it onto, or merge it into, the target branch - no commands or dialogs needed.
- **Configurable Git Command Timeout** - A new `gitGraphPlus.timeout` setting controls how long to wait for a Git command before it is aborted (default 60s). Raise it if the graph times out while loading in a very large repository.

### Bug Fixes
- **Stash Diff Scope** - The diff view for a stash entry now shows only that stash's own changes, instead of also including unrelated changes from the working tree.
- **Rebase & Squash Notification** - You are now notified after squashing commits or completing an interactive rebase, instead of the operation finishing silently.

## 0.5.4 (2026-06-23)

### New Features
- **Squash & Cherry-pick Multiple Commits** - Select consecutive commits directly in the graph (Shift-click for a range, Ctrl/Cmd-click to toggle), then right-click the selection to squash them into one or cherry-pick them all at once. Squashing opens a dialog to edit the combined commit message and warns when a force push will be required.

### Bug Fixes
- **Chrome Network Stall Fix** - Commit author avatars are now fetched and cached in the extension host and shared across windows, instead of loading from gravatar.com in each webview. This prevents the socket exhaustion that could leave Chrome unable to load pages after extended use with multiple windows.

## 0.5.3 (2026-06-21)

### New Features
- **Branch Colors by Pattern** - Assign fixed colors to branches by name pattern (`gitGraphPlus.branchColors`), so important branches always stand out in the graph. The first matching rule wins; branches matching no rule keep an automatic color.
- **Commit Signature Status** - Show GPG/SSH signature verification status next to each commit in the graph (`gitGraphPlus.showSignatureStatus`). The Commit Details panel always shows it on demand regardless of the setting.
- **Custom Graph Color Palette** - Customize the colors auto-assigned to graph rails with your own list of hex colors (`gitGraphPlus.graphColors`), defaulting to the built-in 12-color palette.

### Bug Fixes
- **Branch Color on All Nodes** - A pattern-colored branch now recolors every commit node on its rail, not just the rail line. Previously, commit nodes above the matching branch tip kept the default color while the line was recolored.

## 0.5.2 (2026-06-15)

### New Features
- **New Worktree from the Graph** - Create a worktree straight from the commit graph: a "New Worktree" entry on a branch's context menu and in the commit's "Create" group opens the Add Worktree dialog with the picked branch pre-filled as the start point (which you can still change before confirming).
- **Worktree from an Existing Branch** - When adding a worktree you can now check out an existing branch instead of always creating a new one. Branches already checked out in another worktree are filtered out, and default worktree paths are cleaner.

## 0.5.1 (2026-06-14)

### New Features
- **Worktree Open & Reveal** - Open a worktree in a new VS Code window (or just click it in the sidebar), and reveal it in the file explorer, from the Worktrees view's context menu.

### Improvements
- **Localized Worktree Commands** - The "Open Worktree" and "Open in File Explorer" actions are now translated for Korean and Chinese.
- **Consistent Graph Fonts** - Unified the monospace and header fonts in the commit graph so the SHA column and column headers render consistently.

### Bug Fixes
- **Interactive Rebase in Submodules** - Interactive rebase no longer fails with an ENOTDIR error in submodules and linked worktrees, and the paused-state banner now appears correctly.
- **Branch Badge Icons** - Only the current-branch check mark stays bold; the cloud and other badge icons now render at their normal weight.

## 0.5.0 (2026-06-10)

### New Features
- **Accessible Branch Badges** - Branch badges now carry their color in a solid left accent bar over a neutral fill, with a configurable thickness (`gitGraphPlus.branchBadgeBarThickness`), keeping branch colors legible for color vision deficiency.
- **Partial Stash Restore** - Restore only selected files or folders from a stash instead of the whole stash.
- **Folder Multi-Select** - Ctrl/Cmd-click a folder in a commit's file list to select every file within it.
- **Create Patch from Selection** - Generate a patch file from the selected commit files or folders.
- **Multi-Commit Selection & Compare** - Unified multi-commit selection with compare and per-commit diffs.
- **Configurable Modal Defaults** - Set default options for operation dialogs (push, pull, merge, rebase, and more), including optional follow-up push or cleanup after the operation.
- **Push After Rebase** - Optionally push the branch automatically after a successful rebase.

### Performance
- **Faster Commit Selection** - Reduced the click debounce to 150ms so commit details load more quickly.

### Bug Fixes
- **Multi-Line Rebase Messages** - Interactive rebase reword and squash now preserve the full multi-line commit message instead of just the subject.
- **Repository Dropdown** - Canonicalized repository paths so the dropdown stays in sync, and widened it to fit long names without wrapping.
- **Graph Isolation** - Unrelated commit graphs no longer paint over the active repository.
- **Rebase Conflict Prediction** - More accurate conflict prediction by chaining commits.
- **Delete Remote Tags** - Tags are now deleted from all remotes, not just origin.
- **Interactive Rebase on Windows** - Fixed a failure caused by cmd-shell syntax.
- **Ref Badge Focus Outline** - Removed an unwanted focus outline on ref badges after pressing Esc.

## 0.4.3 (2026-05-31)

### New Features
- **Conflict File Preview** - Merge and rebase modals now list the files predicted to conflict when you hover over the action, so you can spot trouble before running the operation.

### Bug Fixes
- **Git Error Messages** - Failed git operations now surface the remote-provided cause, explaining what actually went wrong.
- **Hover Tooltips** - Tooltips no longer cover the context menu or the color-select dropdown while either is open.

## 0.4.2 (2026-05-24)

### New Features
- **Fast-Forward Without Checkout** - You can now fast-forward a non-current branch up to its upstream without switching to it.
- **Wide Graph Horizontal Scrolling** - Commit graphs with many concurrent branches now scroll horizontally, with the author, SHA, and date columns pinned to the right.
- **Graph Auto-Pan** - As you scroll vertically, the graph pans horizontally to keep the start of the commit message in view.

### Improvements
- **Diff Syntax Highlighting** - Highlighting now follows your VS Code light/dark theme and covers many more languages (Svelte, Vue, Ruby, PHP, SCSS, Kotlin, Swift, C#, TOML, XML, and more) instead of falling back to plain text.
- **Loading Feedback** - Changing filters, refreshing, and pressing Ctrl+R now show a loading state while the graph reloads.

### Performance
- **Faster Rebase Conflict Preview** - The rebase conflict predictor now probes commits in parallel, cutting preview latency on multi-commit branches.
- **Large Diffs** - Very large diffs are now capped with an opt-in "show full diff" button so opening them no longer freezes the panel.
- **Large Repositories** - Faster commit graph rendering and initial load.
- **On-Demand Syntax Grammars** - Diff highlighting grammars load only when a file needs them, keeping the panel light.

### Bug Fixes
- **Load More Button** - Stays in view while the graph is scrolled horizontally.
- **Auto-Refresh** - The graph now refreshes on working-tree changes, and rapid file selections no longer overwrite each other's diffs.

## 0.4.1 (2026-05-21)

### Improvements
- **Modal Polish** - Spaced out the amend modal's option checkboxes, kept the message field scrollable when keeping a long message, centered the checkbox tick, and made the "no conflict" / "staged" status checkmarks a touch bolder.

### Bug Fixes
- **Large Repository Rendering** - The commit graph no longer pushes commit messages off screen or overlaps the SHA and date columns in repositories with many concurrent branches.
- **Custom Git Path** - The extension now honors the VS Code `git.path` setting, so it works when Git is not on the system `PATH` (e.g. portable or MSYS2 installs).
- **Compare View Diffs** - Clicking a file while comparing two commits (or comparing to the working tree) now shows its diff again.
- **Git LFS Warning** - Stopped showing a spurious warning when Git LFS is not installed.

## 0.4.0 (2026-05-20)

### New Features
- **Amend from Graph** - You can now amend the last commit directly from the graph's context menu or keyboard shortcuts.
- **SCM Integration for Uncommitted Changes** - Clicking the uncommitted-changes row (or the new tooltip) now automatically opens the VS Code Source Control view.
- **Rebase Conflict Prediction Limits** - The rebase conflict predictor now surfaces a 20-commit cap when the topic branch has deep history, keeping the UI responsive while providing useful feedback.

### Improvements
- **Fast-Forward Autostash** - Automatic stash popping now works correctly for fast-forward merges, matching standard pull semantics.
- **Stash and Checkout Behavior** - The 'stash and checkout' flow now correctly sets changes aside instead of carrying them over to the target branch.
- **Interactive SCM State** - Double-clicking and using the context menu on uncommitted change files is now supported.
- **Enhanced i18n** - Routed remaining hardcoded English tooltips, modal labels, and CommitDetails labels through the translation system.

### Performance
- **Unified Graph Layout** - Graph layout is now computed once per refresh, significantly reducing CPU usage on large repositories.
- **Shared Reachability Index** - Hash indices are now shared across graph reachability passes, speeding up branch/tag/stash association by up to 30%.
- **Deduplicated Data Fetching** - In-flight fetches for branches, tags, remotes, and worktrees are now deduplicated, preventing redundant git calls during rapid UI interaction.
- **Optimized Highlighting** - Large file diffs are now highlighted in chunks to maintain UI responsiveness during scroll.

### Bug Fixes
- **Improved Diff Parsing** - Diff headers and path resolution are now more robust, correctly handling `+++`/`---` lines and trailing newlines.
- **Pagination Reliability** - Fixed duplication of the UNCOMMITTED and stash rows when navigating paginated log pages.
- **Git-Flow Stability** - Hardened git-flow inputs and guarded against race conditions during diff generation.
- **Worktree Support** - Fixed conflict marker probing and gitdir resolution when working inside linked git worktrees.
- **Search Robustness** - Search handlers are now guarded with sequence counters to prevent stale results from overwriting newer queries.
- **Commit Stats Alignment** - Commit stats are now binned by the author's local time instead of the host's time.
- **Security Hardening** - Improved validation for webview-supplied paths and git payloads.
- (Plus over 20 other stability and correctness improvements)

## 0.3.12 (2026-05-17)

### Improvements
- **Stricter Git Input Validation** - File paths and search inputs are now validated against git's own rules before being passed to the CLI, preventing malformed names (paths starting with `-`, control characters in search queries, file:// remote URLs without scheme allowlist) from being misinterpreted
- **Branch/Tag Name Checks** - Names are now rejected if any slash-separated component is empty, starts with `.`, or ends with `.lock` — matching `git check-ref-format` more closely

### Bug Fixes
- **Interactive Rebase: Reword in Squash Groups** - A reword target followed by squash/fixup now honors the typed final message instead of git's combined-message default
- **Interactive Rebase: Fixup-only Group Message** - Edited target message is no longer silently dropped in fixup-only groups
- **Interactive Rebase: Order-only Changes** - The "Start Rebase" button is now enabled when only commit order has changed
- **Rebase Pause No Longer Shows Error Dialog** - When `edit` step or a conflict pauses the rebase, the redundant error dialog on top of the banner is gone — the banner alone guides next steps
- **Modals Stay Open After Operation Fails** - Failed operations now close the modal that triggered them instead of leaving it sitting open in a stale state
- **Tooltip Escape Inside Modals** - The Escape key now dismisses tooltips even when focus is trapped inside a modal
- **Closing the Panel During a Long Operation** - Closing the Git Graph+ panel while a long git operation is in flight no longer triggers errors when the result tries to post back to the (now-gone) webview
- **Sidebar Auto-refresh Overlap** - Rapid file watcher events can no longer trigger overlapping refreshes that produced inconsistent sidebar state
- **LFS Warning Noise** - Warnings for known-harmless LFS configurations (file:// remote, missing lock server) are suppressed while real failures are still surfaced
- **Windows Repo Paths with Special Characters** - Interactive rebase now works correctly when the repository path contains `&`, `|`, `%`, parentheses, etc.
- **Conflict Banner Localization** - "Merge/Rebase/Revert/Cherry-Pick Conflict" labels and the "Abort" button are now translated in Korean and Chinese

## 0.3.11 (2026-05-17)

### New Features
- **VS Code Credential Prompt on Remote Auth Failure** - When fetch/pull/push fails due to missing or invalid HTTP credentials, Git Graph+ now drives VS Code's built-in credential prompt and retries the command once

### Performance
- **Graph Rendering** - Additional speedups in commit graph rendering hot paths

### Bug Fixes
- **Phantom Rebase State** - Status banner no longer falsely reports a rebase as in progress when `REBASE_HEAD` is left behind after `rebase --continue` succeeds; the rebase state directory is now the canonical marker
- **Nested Git Repositories** - Untracked entries that are nested git repos (not registered as submodules) are now expanded and labeled distinctly instead of showing as an empty diff

## 0.3.10 (2026-05-17)

### New Features
- **Uncommitted Changes Node** - Shows pending uncommitted changes as a virtual node at the top of the commit graph; click to view staged and unstaged diffs in the details panel
- **Copy Short SHA** - New "Copy Short SHA" context menu item on the commit graph

### Improvements
- **Operation Notifications** - Added completion notifications for Delete Remote Branch, Add/Remove Remote, Drop Stash, and Add/Remove Worktree
- **Short SHA in Messages** - Notification messages for rebase, reset, and detached HEAD checkout now show the short (7-char) SHA

### Performance
- **Graph Traversal Speed** - Replaced O(n²) BFS queue with an O(n) index-pointer approach in hot paths, significantly improving rendering on large repositories
- **Diff Syntax Highlighting** - Switched to synchronous highlighting after init, capped at 5,000 lines, and guarded against stale renders when the selected diff changes mid-render
- **Repo Discovery Timeout** - Added 15-second timeout guard to prevent hangs during repository discovery on slow disks

### Bug Fixes
- **Branch Selection Modal** - Fixed missing modal when double-clicking a commit shared by multiple local branches; now shows a dropdown to select the target branch

## 0.3.9 (2026-05-13)

### Bug Fixes
- **Conflict Prediction Accuracy** - Improved conflict prediction for rebase, cherry-pick, and revert operations
- **Fast-forward Notification Order** - Fixed notification order bug in fast-forward that could cause inconsistent state

## 0.3.8 (2026-05-13)

### New Features
- **Resizable File List Panel** - Drag the divider between the file list and diff viewer in the commit details panel to adjust their relative widths (min 120px, max 480px)

### Improvements
- **Ref Badge Icon Alignment** - Fixed vertical alignment of cloud and tag icons in REFS badges in the commit details panel

### Bug Fixes
- **Filter Preservation on Refresh** - Branch and author filters are now correctly preserved across both manual and auto refresh
- **Filter Persistence on Reopen** - Branch and author filters are now correctly restored when the webview panel is closed and reopened

## 0.3.7 (2026-05-12)

### New Features
- **Commit Preview Hover Card** - View commit details by hovering over parent links in the commit details panel
- **Synchronized Diff Scrolling** - Side-by-side diff panes now scroll together for easier comparison

### Improvements
- **Refined Commit Details UI** - Modernized layout with a dedicated card for the commit message, circular avatars, and cleaner metadata display
- **SHA Copy Shortcuts** - Added dedicated buttons to copy both full and short (7-char) SHA hashes in the commit details panel
- **Enhanced Ref Badges** - Consistent badge styling across all reference types for better visual unity
- **Relative UI Scaling** - Switched to relative units (em) for panel buttons to improve theme and font-size compatibility

### Performance
- **Lazy Loading Diffs** - Improved popup responsiveness by implementing lazy loading for commit diff data

### Bug Fixes
- **Type Safety** - Fixed latent TypeScript errors in the message bus and main panel message routing
- **Fullscreen Reset** - Fullscreen state now correctly resets when closing the bottom panel via the Escape key
- **Tooltip Reliability** - Fixed an issue where tooltips could get stuck when a button becomes disabled
- **UI Layout Fixes** - Widen date column, fixed i18n filter tooltips, and moved status bar for better visibility

## 0.3.6 (2026-05-10)

### New Features
- **Branch Filter Dropdown** - Filter the commit graph to show only commits reachable from a selected branch
- **Editor Title Bar Icon** - "Open Git Graph" icon added to the editor title bar for quick access
- **Open File / Open Changes** - Right-click any file in the commit diff viewer to open it or view its changes directly in VS Code

### Improvements
- **Squash Merge** - Auto-commits on success; shows conflict resolution UI when conflicts are detected
- **Graph Rail Colors** - Rail colors assigned by lowest available index (Fork-style) for consistent branch coloring
- **VS Code Notifications** - Success toasts for git operations use native VS Code notifications
- **Toolbar Badge Visibility** - Improved contrast for ahead/behind badges and the unpublished branch icon
- **CommitDetails Font Sizes** - Relative font sizes in the commit details panel for better theme compatibility
- **Search Label** - "All branches" filter label shortened to "All"

### Bug Fixes
- **Git Flow Button** - Git Flow toolbar button is now disabled during loading/operating state, consistent with other toolbar buttons
- **Fast-forward Modal** - Skip the fast-forward confirmation when double-clicking the local branch badge on the current branch
- **Checkout Modal** - Show branch pill only (no commit pill) when checking out a branch with no upstream
- **Modal Input Reset** - Branch rename and stash save modals now reset their input fields when reopened
- **Sidebar JSON Error** - Fixed circular structure to JSON error in sidebar; added missing message handlers

## 0.3.5 (2026-05-07)

### Improvements
- **Banner UI** - Unified all status banners (error, conflict, rebase-pause, bisect) to a consistent card style with rounded corners, margin, and smooth slide-in transitions
- **Conflict Banner** - Replaced the "C" text badge on unresolved files with a proper warning icon; action buttons now use a shared global style
- **Rebase Pause Banner** - Localized the hardcoded English message and buttons (Korean, Chinese Simplified)
- **Error Display** - Error messages now render newlines correctly when multiple conflict files are listed

### Bug Fixes
- **Multi-repo Workspace** - Fixed sidebar and webview falling out of sync when switching repositories in a multi-repo workspace
- **Non-Git Folder** - Opening Git Graph+ in a folder without a Git repository now shows a clear "not a Git repository" message instead of a raw fatal error
- **Error Bar** - Loading spinner no longer stays active after an error occurs; error messages from git are now cleaned up (prefix stripping, hint line filtering, remote error priority)
- **Webview Startup** - Fixed "command not found" error when opening the extension with no workspace folder open

## 0.3.4 (2026-05-06)

### Improvements
- **Tooltip System** — Replaced unreliable native `title=` tooltips with a custom JS-based tooltip action across all UI elements (toolbar, graph, modals, reflog, search, and more)
- **Tooltip UX** — Tooltips now follow the mouse cursor, appear after a short delay, and automatically flip position when near viewport edges to avoid clipping
- **Modal Pill Truncation** — Branch name pills in modal dialogs now truncate with ellipsis when names are too long, with equal max-width distribution between source and target
- **Context Menu** — Submenus now adjust vertical position automatically when they would overflow the bottom of the viewport

### Bug Fixes
- **Multi-repo in Non-Git Root** — Fixed extension not activating correctly when the workspace root is not a Git repository; now auto-discovers and switches to the first valid Git repo on startup (closes #9)
- **Reflog Dangling Icon** — Fixed vertical alignment of the warning icon in Reflog dangling commit rows
- **Reflog Tooltip Overlap** — Dangling tooltip moved from the entire row to the warning icon to prevent double tooltip when hovering the message column
- **Interactive Rebase Pills** — Fixed missing ellipsis truncation on branch name pills in the Interactive Rebase modal
- **worktreePrune** — Fixed incorrect method name call in the worktree prune command handler

## 0.3.3 (2026-05-05)

### New Features
- **Reflog Sub-action Column** — Added a dedicated column for detailed Git operations like `amend`, `squash`, `cherry-pick`, and `rebase` stages
- **Semantic Color Grouping** — Reflog sub-actions are now color-coded by intent (Edit: Orange, Combine: Purple, Integrate: Cyan, Flow: Grey, Abort: Red)
- **Recursive Submodule Discovery** — Auto-detect submodules recursively using `git submodule status --recursive` for better workspace coverage
- **Precision Repo Verification** — Improved nested repository detection using `git rev-parse` to accurately identify independent Git roots

### Improvements
- **Responsive Typography** — Reflog and Graph views now adapt to VS Code's global font size and family settings
- **Multi-repo Sync** — Sidebar views and commands now automatically synchronize when switching between repositories via the toolbar
- **Contextual Initialization** — Automatically opens the repository associated with the active text editor on startup
- **Reflog Layout** — Headers are now sticky and aligned perfectly with rows regardless of scrollbar visibility
- **Repository Naming** — Improved de-duplication for repositories with the same folder name by prepending parent path segments
- **Action Filters** — Added `revert` to the Reflog action filter and fixed various truncation issues for long action names
- **Repository Icons** — Distinct icons added for Root, Nested, and Submodule repository types in the selector
- **Sidebar UX** — Branch folders now automatically expand to reveal the currently checked-out branch

### Bug Fixes
- **Row Alignment** — Fixed an issue where dangling commit indicators would shift row content or appear clipped at the bottom
- **Svelte Reactivity** — Fixed a reactivity warning in the Reset Modal when using Svelte 5 runes

## 0.3.2 (2026-05-03)

### New Features
- **Reflog Pagination** — Added "Load more" button to the Reflog tab (200 entries per page) to improve performance
- **Reflog Reset Default** — Default reset mode in Reflog context menu set to "Hard" for faster recovery

### Improvements
- **UI Consistency** — Unified filter dropdown styles between SearchBar and Reflog

### Bug Fixes
- **Comparison Data** — Fixed missing commit hash in `compareToWorking` and `compareCommits` responses

## 0.3.1 (2026-05-03)

### New Features
- **Reflog search** — Real-time filtering by message or hash directly in the Reflog tab
- **Reflog filter dropdowns** — Separate dropdowns for Ref (HEAD or any branch) and Action type (commit, checkout, reset, rebase, merge, etc.)
- **Per-branch reflog** — Switch the Reflog view to any local branch to see only that branch's ref movements
- **Dangling commit detection** — Reflog entries unreachable from any branch are highlighted with a warning icon and tooltip; recoverable via Reset

### Improvements
- Reflog dangling-only toggle button filters to only dangling entries at a glance
- Match count shown in search bar when filters are active (even without a text query)
- Reflog list scrolling fixed — wrapper layout now correctly constrains the scrollable area
- Various UI polish across Modal, Toolbar, CommitGraph, SearchBar, BisectBanner, and other components

## 0.3.0 (2026-05-02)

### New Features
- **Reflog tab** — Browse the full git reference log with action type (colored dot + label), description, SHA, and elapsed time columns
- **Reflog context menu** — Reset to `HEAD@{N}`, Checkout Commit, Copy SHA directly from any reflog entry
- **Shared modals** — Reset and Checkout Commit modals are now shared between the Graph and Reflog tabs

### Improvements
- Interactive rebase: squash and fixup now prompt for a final commit message inline; edit-pause mode pauses rebase for amending
- Search now matches branch names and tag names in addition to commit messages, authors, and hashes
- Column header font sizes unified across Graph and Reflog (header 11px, row 13px)

### Performance
- CommitGraph: SVG paths, links, and dots now filtered to the visible scroll range — avoids rendering thousands of off-screen elements
- CommitGraph: timed message handlers now tracked with a type-safe `Map` instead of property injection on function objects
- MainPanel: `getLog` requests are now sequenced — stale responses from rapid filter changes are discarded
- git-service: remote name cache is immediately invalidated after `addRemote`/`removeRemote`

### Bug Fixes
- Modal: guard against duplicate `onClose` calls from rapid Escape keypresses
- Suppress expected `rev-parse` failures (MERGE_HEAD, REBASE_HEAD probes) from the activity log on clean repos

## 0.2.11 (2026-04-29)

### New Features
- Copy Commit Info menu item — copies short hash and subject (e.g. `c2e5e67 - fix: some message`)
- Fullscreen expand and close buttons in the commit details panel
- Git Flow finish items now grouped into submenus by type (Feature / Release / Hotfix)

### Improvements
- Commit graph tab renamed from "History" to "Graph"
- Context menu labels corrected: "Checkout Commit", "Cherry-Pick Commit", "Revert Commit"
- "Create Branch Here" renamed to "New Branch"
- Context submenus now flip left automatically when near the right edge of the viewport
- Tab buttons in commit details panel are now flat (no rounded corners)

### Bug Fixes
- Pill badges in modals no longer truncate from the wrong side — switched from `direction: rtl` to standard LTR ellipsis
- Full name tooltip added to all pill badges on hover
- Toolbar project and branch name labels now truncate correctly

## 0.2.10 (2026-04-28)

### Bug Fixes
- Tag body text now displays correctly in the tag details modal
- Search bar no longer triggers double execution on Enter key press
- Submenu alignment and chevron positioning corrected
- Checkbox, filter button, pill truncation, and conflict banner UI polished

## 0.2.9 (2026-04-26)

### New Features
- **Remote source filter**: Filter the commit graph by remote source (closes #5)
- **Conflict prediction for cherry-pick and revert**: Modals now check for conflicts before executing, matching the existing merge/rebase behavior
- **Tag duplicate warning**: Creating a tag with an already-existing name now shows a warning and disables the create button

### Improvements
- **Set upstream modal UX**: Improved layout and interaction flow for the set upstream modal
- **Conflict status labels**: Merge, rebase, cherry-pick, and revert conflict status messages now include the operation name for clarity
- **Conflict status font size**: Conflict status text in action modals aligned to 12px to match button text
- **Remote-ahead commits**: Commits that exist only on the remote are now visually dimmed to distinguish them from local commits

### Performance
- Replace `Array.includes()` with `Set.has()` in graph color recycling (O(n) → O(1))
- Replace `indexOf`+`splice` with single-pass in-place filter in graph builder (O(n²) → O(n))
- Parallelize `getOperationState()` git calls with `Promise.allSettled()` (4 sequential → 1 batch)
- Avoid calling `buildFullGraph()` twice on log refresh

### Bug Fixes
- Set upstream now creates the remote branch when it does not exist yet (closes #3)
- Settings and external git changes are now applied immediately without requiring a restart

## 0.2.8 (2026-04-25)

### Improvements
- **Modal pill icons**: Type icons (branch, commit, tag, cloud, stash) moved inside pill badges across all modals for consistent styling
- **Stash pill color**: Stash pills now use gray to match the graph badge color
- **Flow finish modal**: Branch and tag names in step descriptions are now shown as pill badges

## 0.2.7 (2026-04-25)

### New Features
- **Stash rename**: Stash entries can now be renamed via context menu
- **Tag details modal**: Click "Show details" on a tag to view its name and annotation message
- **Push tag modal**: Push individual tags to a remote directly from the tag context menu
- **Force push modes**: Push modal now offers `--force-with-lease` (safe, default) and `--force` (override) as distinct options
- **Git flag badges**: Modal option labels show the underlying git flag (e.g. `--no-ff`, `--squash`) for transparency

### Improvements
- **Live settings refresh**: `graphSortOrder` and `maxCommits` changes apply immediately without reloading the panel
- **VS Code notifications**: Operation success/failure toasts now use native VS Code notifications instead of in-webview banners
- **Stash ref hidden in commit details**: REFS row is no longer shown for stash commits in the bottom panel (redundant with graph badge)

### Bug Fixes
- **Checkout stash restore**: If checkout or create-branch fails after auto-stash, the stash is now always popped back (previously changes could be left stuck in stash)
- **Flow action validation**: Invalid `flowType` or `action` values now surface as errors instead of silently reporting success
- **Conflict operation type**: `refreshConflicts` no longer defaults to `merge` when no operation is active, preventing a stale conflict banner
- **Interactive rebase dropdown opacity**: Fixed visual regression where action dropdowns appeared faded
- **Load more scroll position**: Scroll position is now preserved when loading additional commits
- **Status bar visibility**: Status bar item is now correctly shown/hidden based on panel state

## 0.2.6 (2026-04-23)

### New Features
- **Graph sort order setting**: Added `gitGraphPlus.graphSortOrder` configuration (`date` / `topological`). Default is `date` (`--date-order`) so commits are sorted chronologically across branches

### Bug Fixes
- **Conflict UI dismissal**: Conflict resolution banner now disappears automatically when a conflict is resolved and committed from the terminal or another UI
- **Root commit diff**: First commit in the repository now correctly shows all added files in the file list
- **Toolbar separators**: Fetch, pull, and push buttons now have separators between them, consistent with the rest of the toolbar

## 0.2.5 (2026-04-22)

### New Features
- **Publish branch button**: Branches with no upstream now show a `cloud-upload` icon (green) in the webview toolbar; clicking it opens the push modal with upstream setup
- **Sidebar buttons open webview modals**: Fetch, pull, and push buttons in the branches view toolbar now open the same confirmation modals as the webview toolbar

### Improvements
- **External conflict detection**: Merge/rebase conflicts triggered from the terminal are now automatically detected and show the conflict resolution UI in the webview
- **Push modal label**: "Create tracking reference" renamed to "Upstream 설정 / Set upstream"
- **Stash badge color**: Stash ref badges in the commit graph changed from purple to gray

## 0.2.4 (2026-04-20)

### New Features
- **Simplified Chinese (zh-cn) localization**: Full UI translation contributed by @baiyibs

### Improvements
- **Diff toolbar fixed on scroll**: File name and inline/side-by-side toggle stay visible when scrolling horizontally
- **Diff horizontal scroll**: Entire diff scrolls as one unit instead of per-line scrollbars
- **Side-by-side diff**: Long lines no longer overlap adjacent panel
- **Bottom panel height**: Now scales with window size (default 35%, min 20%, max 70%)
- **Commit diff load time**: Diff and file list requests run in parallel, reducing latency by ~50%

### Bug Fixes
- **Auth error infinite spinner**: Loading indicator now clears immediately when authentication fails
- **Auth error messaging**: SSH vs HTTPS failures show distinct messages with actionable hints; "Show Error" button exposes raw git output

## 0.2.3 (2026-04-19)

### New Features
- **Checkout keep-changes uses 3-way merge**: "Keep changes and checkout" option now runs `git checkout --merge` so dirty working tree is carried across branch switches via 3-way merge instead of being refused by git

### Improvements
- **Checkout dirty options simplified**: 4 radio options reduced to 3 - "Keep changes and checkout" (merge), "Stash and checkout" (always `-u`), "Discard all changes". Removed the separate tracked-only stash variant to reduce decision fatigue
- **SCM sidebar polish**: Branches view opens expanded by default; pull/push title actions added next to fetch using webview-matching arrow icons; all 5 views (branches, remotes, tags, stashes, worktrees) now declare icons so they render correctly when moved between containers

### Bug Fixes
- **Side-by-side diff syntax highlighting**: Both panes now run through Shiki highlighting (previously only inline mode was highlighted - side-by-side rendered raw text)
- **Hunk headers removed**: Raw unified-diff headers (`@@ -0,0 +1,37 @@`) removed from diff view; replaced with a thin dashed separator between hunks. Line number columns provide position without the visual noise

### Tests
- Added `checkout` option tests covering `--merge`, `--force`, and default invocations (97 tests total)

## 0.2.2 (2026-04-19)

### Security
- **Ref injection hardening**: `GitService.assertSafeRef` rejects empty refs and refs starting with `-` across all methods that forward user input to `git` (checkout, branch ops, merge, rebase, interactiveRebase, cherry-pick, revert, reset, diff, show, tag, ls-tree, format-patch, log, addRemote, setUpstream, bisect, worktreeAdd, pushTag, deleteRemoteBranch/Tag)
- **Path traversal guard**: `getImageBase64` rejects absolute paths and `..` segments
- **Webview HTML escape**: i18n `t()` now escapes parameter values before placeholder substitution; pill markup moved into translation templates. Function replacer avoids `$&`/`$1` pattern interpretation in `replaceAll`

### Bug Fixes
- **View provider dispose leak**: TreeView providers now registered in `context.subscriptions` so their `dispose()` runs on deactivation
- **FileWatcher leak on repo switch**: `MainPanel.switchRepo` removes the stale `FileWatcher` from the disposables array before pushing the replacement
- **Package hygiene**: `.claude/` excluded from `.vsix` so local Claude Code settings no longer ship to the marketplace

### UI/UX
- **Modal text readability**: `.modal-desc` uses `word-break: keep-all` + `overflow-wrap: anywhere` + tighter line-height for natural Korean line wrapping; emphasized phrases no longer break mid-syllable
- **Emphasis class refactor**: Inline `style="color: ..."` replaced with `.modal-emph--danger` / `.modal-emph--info` utility classes across all translations
- **Submenu position fix**: Context submenu wrapped in `position: relative` container so `top: 0` aligns with the trigger row regardless of separators or preceding item count

### Tests
- Added 24 new `GitService` validation tests covering ref rejection (`-foo`, `--hack`, empty) and filePath traversal (94 tests total)

## 0.2.1 (2026-03-24)

### New Features
- **Open worktree in new window**: Checkout blocked modal now offers to open the worktree path in a new VS Code window
- **Checkout stash options**: Added "Stash modified files", "Stash modified + new files", and "Discard all changes" options
- **Remote branch dirty handling**: Remote branch checkout modal includes dirty state options
- **Fast-forward on commit row**: Behind branches show fast-forward modal when checking out from commit row
- **Tag merge**: Tags now have merge option in context menu
- **Diff from compare/working tree**: Double-click files in compare or working tree view to open VS Code diff
- **Push tags to all remotes**: Tag creation pushes to all configured remotes by default

### Improvements
- **Context menu refinement**: Merge only on branch/tag commits, rebase only on non-current-branch, interactive rebase on all
- **Sidebar auto-refresh**: Sidebar tree views update after all git operations
- **Light theme readability**: Darker text colors for warnings, errors, status indicators, pills, and badges
- **Worktree icon**: Updated to codicon-worktree
- **Bottom panel height**: Max height now 70% of viewport (was 600px)

### Bug Fixes
- **Sidebar refresh race condition**: Fixed superseded doFetch preventing tree view updates (fetchId-based check)
- **FileWatcher timer leak**: Cooldown timer now tracked and cleared on dispose
- **Memory: exec() buffer**: Replaced O(n²) string concatenation with Buffer array collection
- **Memory: resize listener**: Fixed potential leak when component unmounts during drag
- **Memory: EventEmitter**: Added dispose() to all view providers
- **Theme detection**: Fixed non-reactive isLight in CommitDetails
- **Process safety**: Added timeouts to predictConflicts (15s) and getImageBase64 (30s/50MB limit)
- **Process safety**: SIGKILL fallback after SIGTERM timeout in exec()
- **Input validation**: Stash index rejects negative/non-integer values
- **Rebase temp file**: Unique filename prevents concurrent rebase collision

### Tests
- Added git-service unit tests (12 tests): stash validation, clean, pushTagToAllRemotes, setExtraEnv, activity log truncation, GitError

## 0.2.0 (2026-03-23)

### New Features
- **Nested git repo discovery**: Auto-detect independent git repos in workspace subfolders (depth 1)
- **Conflict prediction**: Merge/rebase modals show conflict file list via `git merge-tree` before execution
- **Checkout dirty handling**: Unified checkout modal with keep/stash/discard options when uncommitted changes exist
- **Push modal redesign**: Branch → remote pill layout with tracking reference and push-all-tags options
- **Pull modal redesign**: Remote → local branch pill layout with rebase default
- **Stash apply/pop modal**: Shows stash → current branch with kept/deleted highlighting
- **Set upstream modal**: ColorSelect dropdowns for remote and branch selection
- **Worktree checkout guard**: Block checkout on branches used by other worktrees with info modal
- **Open VSX support**: Added Open VSX publishing to release workflow

### Improvements
- **Modal UI unification**: All modals use consistent pill + arrow + codicon layout
- **Color-highlighted warnings**: Destructive action keywords highlighted in red across all modals
- **Radio button options**: Checkout dirty state uses radio buttons instead of multiple buttons
- **Detached HEAD display**: Toolbar shows "(Detached HEAD)" instead of raw ref
- **No-remotes handling**: Push/fetch show error modal with add-remote option when no remotes configured
- **Interactive rebase pill style**: Unified with other modal context cards
- **Branch/tag creation validation**: Block creation when name conflicts with existing branch or tag
- **Bottom panel font sizes**: Increased for better readability, commit body no longer dimmed
- **Graph rail spacing**: Reduced from 14.4px to 12.6px for tighter layout
- **Fetch defaults**: Remote defaults to first remote, prune always on
- **ColorSelect showDot option**: Support dot-free dropdowns for non-color selections
- **Codicon arrows**: Replace HTML arrow entities with codicon icons across all modals
- Remove CLI option names from UI labels

### Bug Fixes
- Fix blue dot (local-only) detection using current branch upstream instead of all remote refs
- Fix remote-ahead BFS to include merged branch commits for gray dot display
- Fix createBranch callback arg order causing `fatal: 'true' is not a commit`
- Fix `--track` only applied for remote branch startPoints, not commit hashes
- Fix `heads/` prefix in branch names when tag/branch names collide
- Fix push using `refs/heads/` refspec to avoid ambiguous ref errors
- Fix merge lines disconnected at remote-tip merge commits
- Fix disabled button appearing active on hover
- Fix secondary button hover using primary button color
- Fix stash with no changes showing no feedback
- Fix clipboard copy showing no feedback
- Fix pull stash-pop failure silently ignored
- Fix auto-open source control sidebar on conflict
- Fix event listener leak in CommitGraph with timed auto-cleanup
- Fix concurrent refreshAll calls with queuing guard
- Fix file watcher losing changes during refresh cooldown
- Fix isDirty detecting untracked files unnecessarily
- Fix hardcoded 'origin' fallback in extension commands
- Add console.warn to empty catch blocks in git-service

## 0.1.6 (2026-03-21)

### New Features
- **Git Flow UI**: Toolbar dropdown with Initialize, Feature/Release/Hotfix Start and Finish modals
- **Git Bisect UI**: Visual bisect with compare-style commit selection, status banner, and good/bad/skip/reset controls
- **LFS file indicators**: LFS-tracked file badges in commit details with lock/unlock management
- **Search by file**: Find all commits affecting a specific file via context menu "File History"
- **Set upstream**: Set upstream tracking branch from branch context menu
- **maxCommits setting**: Configurable maximum number of commits to load (default 1000)
- **autoRefresh setting**: Toggle auto-refresh on repository file changes
- **Stash graph display**: Stash entries now appear as separate rows in the commit graph, positioned above their parent commit
- **Multiple stash support**: All stashes are displayed individually with `stash@{0}`, `stash@{1}`, etc. labels

### Improvements
- **Image diff**: Improved swipe comparison layout and added image metadata display (dimensions, file size)
- **Stash sidebar redesign**: Stash index shown as label, message as description in lighter text
- **Stash context menu**: Uses actual stash index instead of hardcoded index 0
- **README overhaul**: Updated highlights, added 7 feature screenshots with side-by-side layout
- Remove unused settings (`graphRowHeight`, `defaultView`, `showRemoteBranches`, `confirmForcePush`)

### Bug Fixes
- Fix `git log --all` exposing stash internal commits (`index on main`) in the graph
- Fix stash context menu always operating on `stash@{0}` regardless of which stash was clicked

## 0.1.5 (2026-03-20)

### New Features
- **Dim unmerged branch commits**: Commits not on the current branch are visually dimmed for clarity
- **Search redesign**: Local filtering with result highlighting and Enter/Shift+Enter navigation
- **Toolbar UI overhaul**: Compact repo selector, refined icon sizing, and improved refresh behavior
- **Stash button**: Quick stash save from toolbar with SCM integration

### UI/UX Improvements
- **Centralized modal system**: All modals managed via modalStore for consistent behavior
- **Tree view caching and prefetch**: Sidebar tree views load instantly on first expand
- **Row height and badge styling**: Refined graph row height, remote cloud badges, and fast-forward modal
- **Modal icon consistency**: Unified icon usage across all modal dialogs
- **Unified text styling**: Consistent text rendering across graph and log views

### Bug Fixes
- Fix remote-ahead branches not connecting in graph
- Fix race conditions in data loading and tree view reliability
- Fix search debounce causing missed keystrokes
- Fix checkout flow: simplified logic for local, remote, and detached HEAD cases
- Fix delete branch from stash button and SCM integration issues

### Docs
- Improve README with missing features (3 views, interactive rebase UI, reset modes, diff viewer, image diff, patch export, theme support)
- Update CLAUDE.md with additional architecture details

## 0.1.4 (2026-03-20)

### New Features
- **Activity Bar modal unification**: All Activity Bar actions now route through webview modals instead of native dialogs, with auto-open and modal queueing
- **Worktree support**: Add worktree badge on branch refs, AddWorktreeModal with auto-path, and linked branch delete/cleanup
- **Remote branch management**: Delete remote branches from commit graph context menu and Activity Bar, with confirmation modal
- **Conflict resolution UX**: Per-file "Mark as Resolved", abort confirmation modal, auto-refresh via file watcher, 3-way merge editor default
- **Compare highlights**: Blue left bar on base commit, both commits highlighted during comparison, compareRef tracking in uiStore

### UI/UX Improvements
- **Interactive rebase redesign**: Dropdown action selector with icons/descriptions, context card, move up/down buttons on hover, drop warning banner
- **Toolbar compact mode**: Icon-only Fetch/Pull/Push/Refresh buttons, pull/push badge overlay (yellow behind, green ahead), height 40px → 36px
- **Modal consistency**: 7-char short SHA pill badges, modal-context-card in Reset/CherryPick/Revert, unified Rename Branch modal
- **Smart checkout**: Local branch → confirm modal, remote only → CheckoutRemoteModal, no branch → detached HEAD warning
- **Context menu icons**: git-branch, cloud, tag, archive, folder-opened icons with alphabetical sort within ref types
- **Custom checkbox style**: Transparent unchecked, theme-aware checked (blue/red)
- **Local-only dot filtering**: Blue dot shown only on current branch first-parent line, gray dot only for current branch upstream ahead commits

### Bug Fixes
- Switch from `--date-order` to `--topo-order` for correct graph rendering (like Fork)
- Remove post-parse commit sorting that broke topological order
- Add `--track` to `createAndCheckoutBranch` for automatic upstream setup
- Show remote badge only when upstream is explicitly tracked
- Reduce local/remote dot indicator size (7px → 5px)
- Brighten tag (#f0c040) and stash (#c24de0) badge colors

### Refactoring
- Remove unused `Sidebar.svelte`
- Use single `fullRefresh` message for atomic branchData + logData updates
- Add 60+ i18n keys for new modal and conflict resolution strings
- Add CI concurrency control and improved dependency caching
- Add CHANGELOG link to README (English and Korean)

## 0.1.3 (2026-03-19)

### New Features
- **Commit comparison**: Select a base commit, then click another to see the diff between them
- **Compare to local changes**: Compare any commit against current working tree
- **Conflict resolution UI**: Conflict banner with file list, open in editor, Continue/Abort buttons
- **Local-only commit indicators**: Blue dot for unpushed commits
- **Remote-only commit indicators**: Gray dot for commits only on remote (branch behind)
- **Pull-after-checkout prompt**: Offers to pull when checking out a branch that is behind remote
- **Delete tag from remote**: Option to also delete tag from remote when deleting locally
- **Chronological commit ordering**: Committer date-based sorting like Fork

### UI/UX Improvements
- **Modal redesign**: All 21 modals restyled with Hybrid design (pill badges, arrow indicators, context cards)
- **9 shared modal components**: Extracted duplicated modals into reusable components
- **Custom checkbox styling**: Theme-aware checkboxes (transparent unchecked, blue/red checked)
- **Activity log filtering**: Show user actions only by default, toggle to see all internal commands
- **Stats Gravatar avatars**: Profile images in contributor statistics
- **Stats heatmap improvements**: Larger cells, center alignment, hover effects, legend
- **Compare indicator**: Blue themed floating bar with click-to-compare mode
- **Refresh spinner**: Loading indicator on refresh button
- **Context menu positioning**: Uses actual rendered size for viewport boundary detection
- **Escape to close**: Press Escape to close bottom panel
- **Double-click fix**: Click/double-click discrimination prevents panel flicker
- **Text selection prevention**: Disable text selection on commit rows

### Bug Fixes
- Fix codicon font not loading in packaged extension (.vscodeignore allowlist)
- Fix duplicated "Git Graph+" prefix in status bar tooltip
- Fix merge `ffOnly` option not being passed to git
- Fix rename branch from context menu sending empty name (now opens modal)
- Fix compare feature: add missing `compareCommits` message handler
- Fix `compareToWorking`: use correct response format
- Fix file status detection: use `git diff --name-status` instead of guessing from additions/deletions
- Fix remote-only detection when commits are reachable from other merged branches (per-branch ancestor BFS)
- Fix modal options not resetting when reopening (reset, cherry-pick, revert)
- Fix shared modal button alignment (global CSS for `form-actions` and `danger-btn`)
- Fix error messages: show stderr only instead of full git command string

### Refactoring
- Extract 9 shared modal components to `webview-ui/src/components/modals/`
- Add 36+ i18n keys for previously hardcoded modal strings
- Remove unused features: blame view, reflog viewer, file history, PR creation (backend only, no UI)
- Upstream tracking-based local/remote branch matching (with name fallback)
- Separate `GraphDot` localOnly/remoteTip flags from type for correct combined states
- Auto-stage resolved files before continue operation (`git add -A`)
- Clean up unused state variables, functions, imports, and CSS

## 0.1.2 (2026-03-18)

### Bug Fixes
- Fix context menu "Create Tag" sending empty tag name (exit 128 error)
- Fix context menu "Create Branch" sending empty branch name

### Improvements
- Add Fork-style Create Tag modal with commit info, textarea message, and "Push to all remotes" option
- Add Fork-style Create Branch modal with commit info, and "Check out after create" option
- Dynamic button labels: "Create and Push" / "Create and Checkout" based on options

## 0.1.1 (2026-03-17)

### Changes
- Rename display name to "Git Graph Plus"
- Add marketplace categories and keywords
- Add .vscodeignore for optimized package size
- Add CI/CD workflows (build/test on push, release on tag)
- Add demo GIF and marketplace badge to README
- Restrict release workflow to main branch only

## 0.1.0 (2026-03-17)

### Features
- Interactive commit graph with branch/merge visualization and color-coded rails
- Commit details panel with changed files, diffs, and syntax highlighting
- Branch management: create, rename, delete, checkout, merge, rebase
- Tag management: create, push, delete (local and remote)
- Stash support with graph badges and context menu (apply, pop, drop)
- Remote operations: fetch, pull, push with remote selection
- Worktree management: list, add, remove, prune
- Git Flow, Bisect, LFS, and submodule support
- Multi-repository and submodule switching via toolbar dropdown
- Activity Bar sidebar with tree views (Branches, Remotes, Tags, Stashes, Worktrees)
- Commit search by message, author, date range, or hash
- Repository statistics with activity heatmap
- Gravatar avatars for commit authors
- Light/dark/high-contrast theme support
- English and Korean localization

### Settings
- `gitGraphPlus.autoFetch` - toggle periodic auto-fetch
- `gitGraphPlus.autoFetchInterval` - auto-fetch interval (1–60 minutes)
- `gitGraphPlus.locale` - UI language (auto, en, ko)
- `gitGraphPlus.maxCommits` - maximum commits to load
- `gitGraphPlus.graphRowHeight` - commit graph row height
- `gitGraphPlus.defaultView` - default view (graph or log)
- `gitGraphPlus.autoRefresh` - auto-refresh on repository changes
- `gitGraphPlus.showRemoteBranches` - show remote branches in sidebar
- `gitGraphPlus.confirmForcePush` - confirm before force push
