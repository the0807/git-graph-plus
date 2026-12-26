import { prefersReducedMotion } from 'svelte/motion';
import { ROW_HEIGHT } from '../graph-viewport';
import { clipPath, pathWith, rowMorph } from '../row-morph';
import type { GraphScroll } from './graph-scroll.svelte';

const TIMING: KeyframeAnimationOptions = { duration: 280, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };

const rowsOf = (content: Element) => [...content.querySelectorAll<HTMLElement>('.commit-row')];
const metaOf = (content: Element) => [...content.querySelectorAll<HTMLElement>('.meta-row')];
const linesOf = (content: Element) => content.querySelector<SVGSVGElement>('.graph-lines');
const messageOf = (row: Element) => row.querySelector<HTMLElement>('.col-message');

/**
 * Moves the graph from one view of it to the next (a fold, Simplify, a pin, the
 * reflog toggle): rows and lines close up or make room together. The new graph
 * is there at once, and its parts start from their old places. A copy of the old
 * one on top shows the rows and lines that are going. Only what is rendered moves.
 */
export class GraphMorph {
  private old: { content: HTMLElement; top: number; left: number } | null = null;
  private ghost: HTMLElement | null = null;
  private animations: Animation[] = [];

  constructor(private readonly scroll: Pick<GraphScroll, 'container' | 'header'>) {}

  private get content(): HTMLElement | null {
    return this.scroll.container?.querySelector<HTMLElement>(':scope > .scroll-content') ?? null;
  }

  /** Copy the graph; call before the page shows the new one. */
  capture(): void {
    this.end();
    const { container } = this.scroll;
    const { content } = this;
    if (!container || !content || container.clientHeight === 0 || prefersReducedMotion.current) return;
    this.old = { content: content.cloneNode(true) as HTMLElement, top: container.scrollTop, left: container.scrollLeft };
  }

  /** Start moving; call once the new graph is on the page and scrolled. */
  start(before: readonly string[], after: readonly string[]): void {
    const { old, content } = this;
    const { container, header } = this.scroll;
    this.old = null;
    if (!old || !container || !content) return;
    const morph = rowMorph(before, after);

    // The old graph as it was on screen, in the new one's coordinates.
    const shift = container.scrollTop - old.top;
    const startOf = (y: number) => morph.fromOld(y) + shift;
    const oldRows = new Map(rowsOf(old.content).map(row => [row.dataset.hash, row]));

    // The new graph, from the old places.
    const newRows = rowsOf(content);
    const first = after.indexOf(newRows[0]?.dataset.hash ?? '');
    const metas = metaOf(content);
    newRows.forEach((row, i) => {
      const y = (first + i) * ROW_HEIGHT;
      const hash = row.dataset.hash ?? '';
      for (const el of [row, metas[i]]) if (el) this.move(el, startOf(y) - y, 0, morph.kept.has(hash) ? undefined : 'in');
      const from = oldRows.get(hash);
      const [was, is] = [from && messageOf(from), messageOf(row)];
      if (was && is && was.style.paddingLeft !== is.style.paddingLeft) {
        this.animate(is, [{ paddingLeft: was.style.paddingLeft }, { paddingLeft: is.style.paddingLeft }]);
      }
    });
    const span = [first * ROW_HEIGHT, (first + newRows.length) * ROW_HEIGHT] as const;
    const lines = linesOf(content);
    if (lines) {
      this.moveLines(lines, span, startOf, y => y);
      this.animate(lines, [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }]);
    }

    // The old one on top: its lines, and the rows the new one doesn't draw.
    const drawn = new Set(newRows.map(row => row.dataset.hash));
    const firstOld = before.indexOf([...oldRows.keys()][0] ?? '');
    const oldMetas = metaOf(old.content);
    this.showGhost(old, container, header?.offsetHeight ?? 0);
    [...oldRows].forEach(([hash = '', row], i) => {
      const y = (firstOld + i) * ROW_HEIGHT;
      for (const el of [row, oldMetas[i]]) {
        if (!el) continue;
        if (drawn.has(hash) && morph.kept.has(hash)) el.style.visibility = 'hidden';
        else this.move(el, shift, morph.toNew(y) - y, morph.kept.has(hash) ? undefined : 'out');
      }
    });
    const oldLines = linesOf(old.content);
    if (oldLines) {
      this.moveLines(oldLines, [firstOld * ROW_HEIGHT, (firstOld + oldRows.size) * ROW_HEIGHT], y => y + shift, morph.toNew);
      this.animate(oldLines, [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }]).onfinish = () => this.end();
    }
    // Rows on their way up from below the end must not make the graph longer.
    content.style.overflow = 'clip';
  }

  end(): void {
    for (const animation of this.animations) animation.cancel();
    this.animations = [];
    this.ghost?.remove();
    this.ghost = null;
    this.old = null;
    if (this.content) this.content.style.overflow = '';
  }

  private showGhost(old: { content: HTMLElement; left: number }, container: HTMLElement, headerHeight: number): void {
    const ghost = document.createElement('div');
    ghost.className = 'graph-ghost';
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      top: `${container.scrollTop + headerHeight}px`,
      left: `${container.scrollLeft}px`,
      width: `${container.clientWidth}px`,
      height: `${Math.max(0, container.clientHeight - headerHeight)}px`,
    });
    Object.assign(old.content.style, { top: `${-container.scrollTop}px`, left: `${-old.left}px` });
    // Rows are looked up by these, and must not be found in the copy.
    for (const el of old.content.querySelectorAll('[id], [data-hash]')) {
      el.removeAttribute('id');
      el.removeAttribute('data-hash');
    }
    ghost.append(old.content);
    container.append(ghost);
    this.ghost = ghost;
  }

  private animate(el: Element, frames: Keyframe[]): Animation {
    const animation = el.animate(frames, { ...TIMING, fill: 'forwards' });
    this.animations.push(animation);
    return animation;
  }

  /** Move an element between two offsets, showing it only once there is room
   *  for it, or hiding it before that is gone. */
  private move(el: Element, from: number, to: number, fade?: 'in' | 'out'): void {
    if (from !== 0 || to !== 0) this.animate(el, [{ translate: `0 ${from}px` }, { translate: `0 ${to}px` }]);
    if (fade === 'in') this.animate(el, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, {}]);
    if (fade === 'out') this.animate(el, [{}, { opacity: 0, offset: 0.5 }, { opacity: 0 }]);
  }

  private moveLines(svg: SVGSVGElement, [top, bottom]: readonly [number, number], from: (y: number) => number, to: (y: number) => number): void {
    for (const path of svg.querySelectorAll('path')) {
      const clipped = clipPath(path.getAttribute('d') ?? '', top, bottom);
      const [start, end] = [pathWith(clipped, from), pathWith(clipped, to)];
      if (start !== end) this.animate(path, [{ d: `path("${start}")` }, { d: `path("${end}")` }]);
    }
    for (const dot of svg.querySelectorAll('circle, text')) {
      const y = Number(dot.getAttribute('cy') ?? dot.getAttribute('y'));
      this.move(dot, from(y) - y, to(y) - y);
    }
  }
}
