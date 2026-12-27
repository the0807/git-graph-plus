---
paths:
  - "webview-ui/**"
---

# Motion

Motion says where something came from or went. Without that to say, leave it out.

- **Use what is there** before writing an animation:
  - CSS classes of `styles/motion.css`: `.motion-popup` (menus, dropdowns, hover cards), `.motion-overlay` with `.motion-dialog` (modals), `.motion-panel`, `.motion-content` (what took a moment to load), `.motion-wait` (a loading sign), `.motion-chevron`, `.motion-bar`.
  - In `lib/`: `foldSlide` (folded rows), `bannerSlide` (banners), `arrivalFade` (an icon that comes to a row already there), `leaveCopy` (what closes), `utils/list-motion.svelte.ts` (new rows in a list), `utils/reorder-motion.svelte.ts` (rows in a new order), `actions/fade-on-change.ts`, `actions/slide-mark.ts`, `actions/modal-motion.ts` (in `Modal.svelte`: a modal opens with what it loads, and moves to a new height; mark its loading sign `.motion-wait`).
- **Times.** An entrance, exit or fold takes 100-200 ms, and closing is no slower than opening. New keyframes and their times go in `motion.css`, not in a component. What changes on hover, focus or a click (a color, a border, an opacity) takes `var(--motion-hover)`, in the component's own style; a `transition` never has a time of its own (a test checks this).
- **Never make the user wait.** What closes goes at once and `leaveCopy` fades a copy of it, so the next thing can open and take the focus. A loading sign shows only after 200 ms (`.motion-wait`), or it would flash.
- **Every movement can be turned off** (`gitGraphPlus.animations`, or the OS "reduce motion" setting). Script asks `motionOff()` (`lib/motion.svelte.ts`). A new animated class joins the `.no-motion` list in `motion.css`. An element whose own style moves or resizes with a `transition` gets the `motion-moves` class. Only the tint of HEAD's row stays, as it is information.
- **Keep it cheap.** Animate `opacity`, `transform` and `translate`; don't resize what lays the graph out again on every frame. Something with thousands of elements changes at once (see `MAX_ELEMENTS`).
- **Dragging** goes through `PointerDrag` (`lib/utils/pointer-drag.ts`), not HTML5 drag and drop: the OS draws the cursor there, so the closed hand never shows.

## HEAD's row after an operation

The handler passes `showHead` to `refreshAll` (`ShowHead` in `src/utils/message-bus.ts`):

| | When | Operations |
|---|---|---|
| `'scroll'` | HEAD went elsewhere: scroll to it and tint it | rebase (also one stopped at a conflict), squash, reset, undo |
| `'tint'` | A commit was added or replaced at HEAD: tint it and leave the view | merge, cherry-pick, revert, amend, fixup |
| left out | No commit was made here | `--no-commit`, an up-to-date merge, pull, checkout |

After a `'scroll'`, a selected commit that was rewritten away gives its selection to HEAD instead of the tint.
