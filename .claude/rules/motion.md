---
paths:
  - "webview-ui/**"
  - "orca/frame/**"
  - "orca/sidebar/**"
---

# Motion

Motion says where something came from or went. Without that to say, leave it out.

- **Use what is there** before writing an animation:
  - CSS classes of `styles/motion.css`: `.motion-popup` (menus, dropdowns, hover cards; with `.motion-up`, `.motion-to-left` or `.motion-to-right` where it doesn't open downwards), `.motion-overlay` with `.motion-dialog` (modals), `.motion-panel`, `.motion-content` (what took a moment to load, an empty or failed state included), `.motion-open` (the first view of the app), `.motion-wait` (a loading sign), `.motion-chevron` (a row that folds), `.motion-turn` (the arrow of a button with a menu), `.motion-tip` (tooltips), `.motion-bar` (a bar that grows to its value), `.motion-dim` with `.motion-late` (content that stays while it is read again).
  - In `lib/`: `foldSlide` (folded rows), `bannerSlide` (a bar that comes in above the content), `barSlide` (a button that comes into a bar), `arrivalFade` (an icon that comes to a row already there, or a count that comes and goes on a button), `leaveCopy` (what closes), `followCards` (`lib/utils/diagram-motion.svelte.ts`: the cards of a run's diagram as its jobs change, with the lines measured on every frame), `DiagramGlide` (the same file: the diagram moves together with the panel that opens or closes below), `removeAfterAnimation` (an element of your own that fades away), `utils/list-motion.svelte.ts` (new rows in a list), `utils/reorder-motion.svelte.ts` (rows in a new order), `utils/graph-morph.ts` (one graph to the next), `utils/panel-resize-motion.svelte.ts` (a panel or a column that changes its size), `actions/fade-on-change.ts` (an element that stays and shows something else), `actions/slide-mark.ts`, `actions/fill-as-head.ts` (a ref badge as its branch is checked out or left), `actions/modal-motion.ts` (in `Modal.svelte`: a modal opens with what it loads, and moves to a new size; mark its loading sign `.motion-wait`).
- **Times.** An entrance, exit or fold takes 100-200 ms, and closing is no slower than opening. New keyframes and their times go in `motion.css`, not in a component. What changes on hover, focus or a click (a color, a border, an opacity) takes `var(--motion-hover)`, in the component's own style, and a color that changes without the user touching it (the branch in the toolbar as HEAD scrolls out of view) `var(--motion-tint)`; a `transition` never has a time of its own (a test checks this).
- **Move what stays, fade what is new.** What is in both the old and the new content moves to its new place. Content that has nothing in common with what it replaces, as after a switch of the repository, fades in. The details and files of another commit take the place of the last ones at once (`heldValue` keeps those while the new ones are read). What stands side by side comes in together, or one pushes the other aside. The same step has the same motion in every view.
- **In turn, for what a branch passes.** As a push or pull takes the dots of its commits away, the badge it leaves goes first, then they go one after another up to its new badge (`lib/dot-turns.ts`). The badge then takes the place of the remote's: `origin/` fades, the name slides into its place and the color fills it, as on a checkout (`lib/badge-takeover.ts`), never one badge fading over the other. That is the one move that takes longer (at most 340 ms, and 420 ms with such a badge), however many the dots: those in view share the time. With a single dot it is over 110 ms sooner, as there is only one step to wait for. A checkout of another branch passes no commits, so there all of them change at once.
- **A badge that stays changes by its parts.** As a branch gets an upstream or loses it, or is pushed, the cloud makes its room in the badge or gives it back (`lib/badge-icons.ts`), and what is after it follows.
- **Never make the user wait.** What closes goes at once and `leaveCopy` fades a copy of it, so the next thing can open and take the focus. A loading sign shows only after 200 ms (`.motion-wait`), or it would flash.
- **Every movement can be turned off** (`gitGraphPlus.animations`, or the OS "reduce motion" setting). Script asks `motionOff()` (`lib/motion.svelte.ts`). A new animated class joins the `.no-motion` list in `motion.css`. An element whose own style moves or resizes with a `transition` gets the `motion-moves` class. Only the tint of HEAD's row stays, as it is information.
- **Keep it cheap.** Animate `opacity`, `transform` and `translate`; don't resize what lays the graph out again on every frame (a single badge in its row may). Something with thousands of elements changes at once (see `MAX_ELEMENTS`).
- **Dragging** goes through `PointerDrag` (`lib/utils/pointer-drag.ts`), not HTML5 drag and drop: the OS draws the cursor there, so the closed hand never shows.

## HEAD's row after an operation

The handler passes `showHead` to `refreshAll` (`ShowHead` in `src/utils/message-bus.ts`):

| | When | Operations |
|---|---|---|
| `'scroll'` | HEAD went elsewhere: scroll to it and tint it | rebase (also one stopped at a conflict), squash, reset, undo |
| `'tint'` | A commit was added or replaced at HEAD: tint it and leave the view | merge, cherry-pick, revert, amend, fixup |
| left out | No commit was made here | `--no-commit`, an up-to-date merge, pull, checkout |

After a `'scroll'`, a selected commit that was rewritten away gives its selection to HEAD instead of the tint.
