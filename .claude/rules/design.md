---
paths:
  - "webview-ui/**"
  - "orca/frame/**"
  - "orca/sidebar/**"
---

# Design

The look is settled: extend it, don't restyle. The values are in `styles/tokens.css`, and what components share in `styles/shared.css` and `styles/modal.css`. Look for a class there before writing a rule.

- **Theme first.** Colors come from the tokens, which take the theme's `--vscode-*`. Check dark, light and both high contrast themes. Text needs 4.5:1 on what is behind it, and an icon 3:1, on a selected row too. So secondary text has `--text-secondary` and never an `opacity` on top. `--text-primary` is the editor's text color, as the page has its background; a surface with another one (menu, modal, card, toolbar) is in the list in `shared.css` that sets it back to `--vscode-foreground`. A color that is fine on dark is seldom so on light: where a theme's own is too faint, the token has a value for each.
- **One meaning per color.** `--status-success` went well, `--status-danger` failed or destroys, `--status-warning` needs a look or is under way; what has not started is `--text-secondary`. The same state has the same color in every view. Never color alone: an icon or a word says it too.
- **Size.** The page takes on a small part of a change in `editor.fontSize` (`SHARE` in `lib/ui-scale.svelte.ts`). Text, icons, badges and rows grow by the same ratio. Sizes are in `rem` (see `webview.md`), lines stay 1px, and diff code has the editor's own font size.
- **Text** has four steps: `--text-lg` for the title of a view or a modal, `--text-base` for what is read, `--text-sm` for what goes with it, `--text-xs` for captions and counts.
- **Corners** go by role, not by taste (a test allows only the tokens):

| Token | On |
|---|---|
| `--radius-dialog` (12) | modals |
| `--radius-box` (8) | menus, cards, lists, warnings |
| `--radius-control` (6) | buttons, fields, selects, badges of refs, flags of options |
| `--radius-small` (4) | what is inside a control or a menu: its rows, checkboxes, inline code |
| `--radius-pill` | counts |

- **Lines.** `--border-color` for boxes, headers and between rows. Inside a modal, menu, card or the message of a commit it is already a stronger gray, as the theme's own can hardly be seen there. Rows have a line between them where an entry takes several lines, and in a modal always. A list of single lines, read by its columns, has none.
- **Grays.** `--fill-soft` for a box set off from its surroundings (also a search field), `--fill` for a track or a hovered button, `--fill-strong` for a raised key or a border on a badge. No fixed gray of your own.

## Badges

- **Refs** (`.ref-badge`, in a modal `.modal-pill`): the icon of the kind on a block in the badge's color, the name on a neutral fill. Only the current branch is filled with its color. Set `--badge-color`; the ink on it is worked out from there.
- **On a graph row** the badges leave the title room: the last ones fold into a count of their kind (`lib/badge-fold.ts`), and the name of the first is cut only after that. What is folded can still be used, from the count's card.
- **A branch's pull request** (`BranchRequestMark.svelte`) ends its badge, after a short line: open in green, a draft in gray, merged in purple, closed in red, and in orange what is to be done first (conflicts, requested changes), each with a shape of its own. The current branch's badge isn't filled there, so they have the same colors on it. Under the mouse only that end lights up, as a click on it does something else. What else there is to say goes in its tooltip.
- **In a modal** the color tells the part: `--source` green, `--target` blue, `--danger` red. The row of them has no background of its own.
- **A modal's width** is one of two: narrow, or `wide` while it lists commits or other long rows. Bind `wide` to the list (`wide={listed}`, set from `CommitRangeList`'s `onLoad`), so that without one it stays narrow; the move between them is `modal-motion.ts`'s. A new one that loads its list gets a case in `components/modals/__tests__/modal-width.test.ts`.
- **A modal's order**: what it acts on (the pills), the commits it is about, the options, then the warnings and buttons.
- **Fonts.** The editor's font is for code, commands, logs, hashes (not in a pill) and the text of a commit message. All else has the page's own: names of files and branches, paths, addresses, letters such as `M`, and numbers, with `tabular-nums` in a column.
- **Flags** (`.modal-flag-badge`): the git option a choice stands for, in the editor's font, right after its label.
- **Counts** (`.count-pill`): a number beside a name. Leave it out while the number isn't known: 0 is an answer.

## Diagram of a run

- **Cards** (`JobCard.svelte`) have one look for both forges: `--fill-soft` on the page, a thin border, `--radius-box`. The border is `--accent` where it holds the job shown, else always the same: that a job failed is up to its icon, and one not started has faint text. A skipped one has no fill and says so with its icon alone. Several jobs have a head with their name and count; with no name to share there is none, only the jobs.
- **Lines** are gray and say only what waits for what, never how a job went: the icons do that. `--accent` marks those of the card shown or under the mouse, but not between GitLab's stages, whose lines only tell the order: there the rows of the jobs it waits for, or that wait for it, are marked with `--accent-soft`. Jobs that wait for the same share a trunk.
- **A dot for a state** is `--status-warning`, as what runs, for what could run but for a free runner (also a whole run), and gray for a job or step whose turn hasn't come: that is where a run is held up.
- **A job that failed without failing its run** is an orange warning sign, and so is a card with one that else went well. A run shows none: its list doesn't tell.
- **A job to start by hand** has its button on the row at all times, where the user may start it; others show on hover. That it is one is up to its icon.
- **Where lines reach a card** is the same dot, however many they are and whatever the job is.
- Cards fold or fade, but don't move for a hover or a click elsewhere.

## Buttons and fields

- One `primary` per view or modal: the filled button color is for that alone. What is picked or switched on takes `--accent`, and so does the branch in the toolbar while HEAD is out of view, as a click then has somewhere to go.
- To pick one: `.underline-tabs` for the parts of a view, `.segmented` for the ways to show the same thing. Both move their mark with `slideMark`.
- What deletes or can't be undone is a `danger-btn` (`--button-danger-bg`, not the theme's red, which is for text), and Enter doesn't press it.
- What is only an icon is an `.icon-btn` with an `aria-label` and a tooltip. A toggle has `aria-pressed`, and a button with a menu `aria-haspopup` and `aria-expanded`.
- Waiting for the host shows on the button that asked: disabled, with a `.spinner` in place of its icon.
- A button that opens a menu looks different from one that acts: it has a down arrow (`.motion-turn`), also where only its icon fits. An icon that means a menu by itself (☰) needs none.
- `:focus-visible` shows an outline in `--accent`. What opens takes the focus, and gives it back on Esc. Lists and menus move with the arrows, Home and End (`lib/menu-keys.ts`).

## Status bars

A state that lasts, and that the user leaves by an action (a conflict, a pinned commit, an error), is a bar across the page under the toolbar, never a card or something over the graph: `layout/StatusBar.svelte`. One line with the icon, a title and a detail on the left, and the actions on the right: what aborts first, the main one last. What needs more than a line folds.

## Icons

Codicons, as they are: no redrawn or rounded copies. Give an icon that says something by itself `role="img"` and a label.

## Tooltips

`use:tooltip` (`lib/actions/tooltip.ts`), and only for what the screen doesn't say:

- the name of an icon, the full form of a short one (a hash, a date), why something is disabled;
- a text of any length that may be cut: `ifCut(text)`, which shows only then.

Never one that repeats a label in full view. Where a menu turns them off (`suppressTooltips`), use `title` for a text that is cut.

## Text

- Empty, loading and failed are three states with a text each. Don't show "none" before the answer came.
- A name of any length gets one line and an ellipsis (`.truncate`), not a wrapped row. What stands beside it keeps its size.

## Changing it

A change to the layout, the look or how something behaves needs the user's yes first: show it next to what is there now. What was decided is written here as the rule behind it, not as the one place it was decided for.
