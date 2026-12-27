import { flushSync, onMount } from 'svelte';

/** How far outside the view blocks are drawn already, so that scrolling
 *  doesn't come to an empty one. */
const MARGIN_PX = 1000;

/** Whether a block's rows are drawn. */
export class BlockState {
  near = $state(false);
  /** Holds an end of the selected text, or is about to be copied. */
  selected = $state(false);
  readonly drawn = $derived(this.near || this.selected);

  constructor(near: boolean) {
    this.near = near;
  }
}

/** What scrolls `el` up and down. */
function scrollerOf(el: Element | null): Element | null {
  for (let at = el; at; at = at.parentElement) {
    if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

/**
 * Which blocks of a long list are drawn: those near the view, as the others
 * only keep their height. Text can still be selected and copied across blocks
 * that aren't drawn. Create it while a component initializes; the blocks go
 * inside `pane`, which scrolls or is in what does.
 */
export class BlocksInView {
  private readonly blocks = new Map<Element, BlockState>();
  private observer: IntersectionObserver | null = null;

  constructor(private readonly pane: () => Element | undefined) {
    onMount(() => {
      const onCopy = () => this.drawSelected();
      document.addEventListener('selectionchange', this.keepSelectionEnds);
      // Before the browser takes the text, which it does after this event.
      document.addEventListener('copy', onCopy, true);
      return () => {
        document.removeEventListener('selectionchange', this.keepSelectionEnds);
        document.removeEventListener('copy', onCopy, true);
        this.observer?.disconnect();
      };
    });
  }

  /** For `use:` on a block's element, which is to have the height of its rows. */
  track = (el: Element, state: BlockState): { destroy: () => void } => {
    this.observer ??= new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        const block = this.blocks.get(target);
        if (block) block.near = isIntersecting;
      }
    }, { root: scrollerOf(this.pane() ?? el.parentElement), rootMargin: `${MARGIN_PX}px 0px` });
    this.blocks.set(el, state);
    this.observer.observe(el);
    return {
      destroy: () => {
        this.blocks.delete(el);
        this.observer?.unobserve(el);
      },
    };
  };

  /** Draw all of the selected text; call before it is read. */
  drawSelected(): void {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    for (const [el, block] of this.blocks) {
      if (range.intersectsNode(el)) block.selected = true;
    }
    flushSync();
  }

  // The selection would move if the text it starts or ends in went away.
  private keepSelectionEnds = (): void => {
    const selection = document.getSelection();
    const ends = selection && !selection.isCollapsed ? [selection.anchorNode, selection.focusNode] : [];
    for (const [el, block] of this.blocks) block.selected = ends.some(end => el.contains(end));
  };
}
