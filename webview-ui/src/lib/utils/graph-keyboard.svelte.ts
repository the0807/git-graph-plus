import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
import { setMergeCollapsed, type Fold } from '../graph-fold';
import { computeJumpTarget, computeNavigationTarget, MAX_JUMP_PATH } from '../graph-navigation';
import { commitStore } from '../stores/commits.svelte';
import { modalStore } from '../stores/modals.svelte';
import { uiStore } from '../stores/ui.svelte';
import { getVsCodeApi } from '../vscode-api';
import type { BisectPick } from './bisect-pick.svelte';
import type { GraphFocus } from './graph-focus.svelte';
import type { GraphScroll } from './graph-scroll.svelte';
import { surfaceFailure } from './surface';
import { isTypingInField } from './typing-target';

interface KeyboardOptions {
  scroll: GraphScroll;
  focus: GraphFocus;
  bisect: BisectPick;
  foldOf: (hash: string) => Fold | undefined;
  /** Whether a finished bisect is on screen. */
  bisectFound: () => boolean;
  menuOpen: () => boolean;
}

/** The graph's keys: ↑/↓ between commits, Ctrl/Cmd with them to jump, ←/→ to
 *  fold, Esc to step back out. */
export class GraphKeyboard {
  // Trail of commits visited during the current run of Ctrl/Cmd jumps, so reversing
  // a jump returns to where we came from. Cleared by any non-jump navigation.
  private path: string[] = [];

  // Built once per graph change, not on every arrow keypress: a key repeat
  // over 100k commits would otherwise filter and scan the list each time.
  private readonly commits = $derived(commitStore.graphCommits.filter(c => c.hash !== UNCOMMITTED_HASH));
  private readonly positions = $derived(new Map(this.commits.map((c, i) => [c.hash, i])));

  constructor(private readonly options: KeyboardOptions) {}

  /** End the current run of jumps. */
  endJumps(): void {
    this.path = [];
  }

  onkeydown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.escape(e);
    else this.navigate(e);
  };

  private escape(e: KeyboardEvent): void {
    const { bisect } = this.options;
    // An Esc that closed something else (a modal, a menu, the search field or
    // its dropdowns) is spent: it must not also reset a bisect or leave the
    // multi-selection.
    if (e.defaultPrevented || modalStore.anyOpen || this.options.menuOpen()) return;
    // Spent here too, so the app's Esc doesn't also close the details panel.
    if (bisect.bad) { e.preventDefault(); bisect.bad = null; }
    else if (this.options.bisectFound()) { e.preventDefault(); getVsCodeApi().postMessage({ type: 'bisectReset' }); }
    // 1st Esc closes the open bottom panel; 2nd Esc clears the selection.
    else if (uiStore.multiSelectArmed && uiStore.showBottomPanel) { uiStore.showBottomPanel = false; }
    else if (uiStore.multiSelectArmed) { uiStore.exitMultiSelect(); }
  }

  // ←/→ fold and unfold the selected merge (#95), like a tree view.
  private foldKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    // A file selected in the commit details takes ←/→ (folder folding).
    if (uiStore.commitFileSelected) return;
    if (modalStore.anyOpen || uiStore.multiSelectArmed || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingInField()) return;
    const hash = uiStore.selectedCommitHash;
    if (!hash) return;
    const fold = this.options.foldOf(hash);
    if (e.key === 'ArrowLeft' && fold === 'expanded') { e.preventDefault(); setMergeCollapsed(hash, true); }
    else if (e.key === 'ArrowRight' && fold === 'collapsed') { e.preventDefault(); setMergeCollapsed(hash, false); }
  }

  private navigate(e: KeyboardEvent): void {
    this.foldKey(e);
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    // Ignore while a modal is open, a multi-select range is armed, or the user
    // is typing in an input (e.g. the search box).
    if (modalStore.anyOpen || uiStore.multiSelectArmed) return;
    // A file selected in the commit details takes plain ↑/↓ (file navigation).
    if (uiStore.commitFileSelected && !(e.ctrlKey || e.metaKey)) return;
    if (isTypingInField()) return;

    const { scroll, focus } = this.options;
    const dir = e.key === 'ArrowDown' ? 'down' : 'up';
    e.preventDefault();

    if (e.ctrlKey || e.metaKey) {
      const result = computeJumpTarget(this.commits, uiStore.selectedCommitHash, dir, this.path, MAX_JUMP_PATH, this.positions);
      this.path = result.path;
      if (result.target) {
        uiStore.selectSingle(result.target);
        scroll.scrollIntoView(result.target, 'edge');
        surfaceFailure(focus.focusRow(result.target));
      }
      return;
    }

    // Plain step abandons the jump exploration path.
    this.path = [];
    const target = computeNavigationTarget(this.commits, uiStore.selectedCommitHash, dir, this.positions);
    if (target) {
      uiStore.selectSingle(target);
      scroll.scrollIntoView(target, 'edge');
      surfaceFailure(focus.focusRow(target));
    }
  }
}
