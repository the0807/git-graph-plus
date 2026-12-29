import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
import { rowHeight } from '../graph-viewport';
import { motionOff } from '../motion.svelte';
import { clipPath, overtaken, pathWith, rowMorph } from '../row-morph';
import type { GraphScroll } from './graph-scroll.svelte';

/** Also of what moves in a list (list-motion.svelte.ts). The duration is
 *  --motion-morph in styles/motion.css too, for the badges. */
export const MORPH_TIMING: KeyframeAnimationOptions = { duration: 200, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };

const rowsOf = (content: Element) => [...content.querySelectorAll<HTMLElement>('.commit-row')];
const metaOf = (content: Element) => [...content.querySelectorAll<HTMLElement>('.meta-row')];
const linesOf = (content: Element) => content.querySelector<SVGSVGElement>('.graph-lines');
const messageOf = (row: Element) => row.querySelector<HTMLElement>('.col-message');

/** A badge, the subject or a mark in a row's message, and how far it is from
 *  where the message starts. */
interface MessagePart { el: HTMLElement; left: number }

const PART_KINDS = ['commit-subject', 'fold-count', 'local-dot', 'remote-dot'];

/** The parts of a row's message by what they stand for, so that those of two
 *  graphs can be matched. `el` is taken from `copy`, which has no layout. */
function messageParts(row: Element, copy: Element = row): Map<string, MessagePart> {
  const parts = new Map<string, MessagePart>();
  const [message, copied] = [messageOf(row), messageOf(copy)];
  if (!message || !copied) return parts;
  const start = parseFloat(message.style.paddingLeft) || 0;
  [...message.children].forEach((part, i) => {
    const kind = PART_KINDS.find(k => part.classList.contains(k)) ?? part.textContent.trim();
    let key = kind;
    for (let n = 2; parts.has(key); n++) key = `${kind} ${n}`;
    parts.set(key, { el: copied.children[i] as HTMLElement, left: (part as HTMLElement).offsetLeft - start });
  });
  return parts;
}

/**
 * Moves the graph from what it was to what it is now (a commit, a rebase, a
 * fold, a filter): rows and lines close up or make room together. The new graph is there at once, and its parts start from their old places. A copy of the old
 * one on top shows the rows and lines that are going. Only what is rendered moves.
 * With no commit in both, as in another repository, the new one fades in.
 */
export class GraphMorph {
  private old: { content: HTMLElement; parts: Map<string, MessagePart>[]; top: number; left: number; opacity: string } | null = null;
  private ghost: HTMLElement | null = null;
  private both: HTMLElement | null = null;
  private animations: Animation[] = [];

  constructor(private readonly scroll: Pick<GraphScroll, 'container'>) {}

  private get content(): HTMLElement | null {
    return this.scroll.container?.querySelector<HTMLElement>(':scope > .scroll-content') ?? null;
  }

  /** Copy the graph; call before the page shows the new one. */
  capture(): void {
    this.end();
    const { container } = this.scroll;
    const { content } = this;
    if (!container || !content || container.clientHeight === 0 || motionOff()) return;
    const copy = content.cloneNode(true) as HTMLElement;
    const copiedRows = rowsOf(copy);
    const parts = rowsOf(content).map((row, i) => messageParts(row, copiedRows[i]));
    this.old = { content: copy, parts, top: container.scrollTop, left: container.scrollLeft, opacity: getComputedStyle(content).opacity };
  }

  /** Start moving; call once the new graph is on the page and scrolled. `place`
   *  is where it was scrolled to before any jump that came with it. */
  start(before: readonly string[], after: readonly string[], place: number): void {
    const { old, content } = this;
    const { container } = this.scroll;
    this.old = null;
    if (!old || !container || !content) return;
    // A jump went on to other rows, which were not on screen.
    if (Math.abs(container.scrollTop - place) > container.clientHeight) return;
    const morph = rowMorph(before, after);
    // Another repository: nothing moves from the one to the other.
    if (![...morph.kept].some(hash => hash !== UNCOMMITTED_HASH)) {
      this.animate(content, [{ opacity: 0 }, { opacity: 1 }]).onfinish = () => this.end();
      return;
    }

    // Below the header, whose height has a fraction: rounded, the old lines
    // would be a little off the new ones, and those that stay would twitch.
    const contentTop = content.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientTop + container.scrollTop;
    // The old graph as it was on screen, in the new one's coordinates.
    const shift = container.scrollTop - old.top;
    const startOf = (y: number) => morph.fromOld(y) + shift;
    const oldRows = new Map(rowsOf(old.content).map(row => [row.dataset.hash, row]));

    const oldParts = new Map([...oldRows.keys()].map((hash, i) => [hash, old.parts[i]]));

    // The new graph, from the old places. Measured before anything moves.
    const newRows = rowsOf(content);
    const newParts = new Map(newRows.map(row => [row.dataset.hash, messageParts(row)]));
    const first = after.indexOf(newRows[0]?.dataset.hash ?? '');
    const metas = metaOf(content);
    newRows.forEach((row, i) => {
      const y = (first + i) * rowHeight();
      const hash = row.dataset.hash ?? '';
      for (const el of [row, metas[i]]) if (el) this.move(el, startOf(y) - y, 0, morph.kept.has(hash) ? undefined : 'in');
      const from = oldRows.get(hash);
      const [was, is] = [from && messageOf(from), messageOf(row)];
      if (was && is && was.style.paddingLeft !== is.style.paddingLeft) {
        this.animate(is, [{ paddingLeft: was.style.paddingLeft }, { paddingLeft: is.style.paddingLeft }]);
      }
      if (from && morph.kept.has(hash)) this.moveParts(oldParts.get(hash), newParts.get(hash));
    });
    const span = [first * rowHeight(), (first + newRows.length) * rowHeight()] as const;
    const lines = linesOf(content);
    const oldLines = linesOf(old.content);
    // As when only a badge changed.
    const sameLines = shift === 0 && lines?.innerHTML === oldLines?.innerHTML;

    // The old one on top: the rows the new one doesn't draw.
    const drawn = new Set(newRows.map(row => row.dataset.hash));
    const firstOld = before.indexOf([...oldRows.keys()][0] ?? '');
    const oldMetas = metaOf(old.content);
    this.showGhost(old, container, contentTop);
    [...oldRows].forEach(([hash = '', row], i) => {
      const y = (firstOld + i) * rowHeight();
      for (const el of [row, oldMetas[i]]) {
        if (!el) continue;
        const stays = drawn.has(hash) && morph.kept.has(hash);
        // Its badges that go still show.
        if (stays) el.style.visibility = 'hidden';
        if (!stays || el === row) this.move(el, shift, morph.toNew(y) - y, morph.kept.has(hash) ? undefined : 'out');
      }
    });
    // Dimmed while a slow filter loaded: it comes back together with the new one.
    if (Number(old.opacity) < 1) this.animate(old.content, [{ opacity: old.opacity }, { opacity: 1, offset: 0.5 }, { opacity: 1 }]);
    oldLines?.remove();
    if (lines && oldLines && !sameLines) {
      const now = this.showLines(content, lines, oldLines, container.scrollLeft - old.left);
      this.moveLines(now, span, startOf, y => y);
      this.moveLines(oldLines, [firstOld * rowHeight(), (firstOld + oldRows.size) * rowHeight()], y => y + shift, morph.toNew);
      this.animate(now, [{ opacity: 0 }, { opacity: 1 }]);
      this.animate(oldLines, [{ opacity: Number(old.opacity) }, { opacity: 0 }]);
    }
    // They all take the same time.
    if (this.animations.length > 0) this.animations[0].onfinish = () => this.end();
    else this.end();
    // Rows on their way up from below the end must not make the graph longer.
    content.style.overflow = 'clip';
  }

  end(): void {
    for (const animation of this.animations) animation.cancel();
    this.animations = [];
    this.ghost?.remove();
    this.ghost = null;
    this.both?.remove();
    this.both = null;
    this.old = null;
    if (this.content) this.content.style.overflow = '';
  }

  private showGhost(old: { content: HTMLElement; left: number }, container: HTMLElement, contentTop: number): void {
    const ghost = document.createElement('div');
    ghost.className = 'graph-ghost';
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      top: `${container.scrollTop + contentTop}px`,
      left: `${container.scrollLeft}px`,
      width: `${container.clientWidth}px`,
      height: `${Math.max(0, container.clientHeight - contentTop)}px`,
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

  /** The lines of both graphs in the place of the new one's. They are added up
   *  (`plus-lighter`), not laid over each other: what is the same in both looks
   *  the same all the way, and doesn't flicker. Returns the copy of the new ones. */
  private showLines(content: HTMLElement, lines: SVGSVGElement, oldLines: SVGSVGElement, left: number): SVGSVGElement {
    const both = document.createElement('div');
    both.className = 'graph-ghost-lines';
    both.setAttribute('aria-hidden', 'true');
    const now = lines.cloneNode(true) as SVGSVGElement;
    oldLines.style.left = `${left}px`;
    oldLines.style.mixBlendMode = 'plus-lighter';
    both.append(now, oldLines);
    content.append(both);
    this.both = both;
    this.animate(lines, [{ visibility: 'hidden' }, { visibility: 'hidden' }]);
    return now;
  }

  private animate(el: Element, frames: Keyframe[]): Animation {
    const animation = el.animate(frames, { ...MORPH_TIMING, fill: 'forwards' });
    this.animations.push(animation);
    return animation;
  }

  /** Show an element only once there is room for it, or hide it before that is gone. */
  private fade(el: Element, way: 'in' | 'out'): void {
    this.animate(el, way === 'in'
      ? [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, {}]
      : [{}, { opacity: 0, offset: 0.5 }, { opacity: 0 }]);
  }

  /** Move an element between two offsets. */
  private move(el: Element, from: number, to: number, fade?: 'in' | 'out'): void {
    if (from !== 0 || to !== 0) this.animate(el, [{ translate: `0 ${from}px` }, { translate: `0 ${to}px` }]);
    if (fade) this.fade(el, fade);
  }

  /** Within a row that stays: badges come and go, and the rest makes room. */
  private moveParts(before: Map<string, MessagePart> | undefined, after: Map<string, MessagePart> | undefined): void {
    if (!before || !after) return;
    const lefts = (parts: Map<string, MessagePart>) => new Map([...parts].map(([key, { left }]) => [key, left]));
    // A badge goes over those it passes, and they step back meanwhile, or the
    // names would run into each other.
    const passed = overtaken(lefts(before), lefts(after));
    for (const key of passed) {
      this.animate(after.get(key)!.el, [{}, { opacity: 0.3, offset: 0.3 }, { opacity: 0.3, offset: 0.6 }, {}]);
    }
    for (const [key, { el, left }] of after) {
      const from = before.get(key);
      if (!from) this.fade(el, 'in');
      else if (from.left !== left) {
        this.animate(el, [{ translate: `${from.left - left}px` }, { translate: '0px' }]);
        if (passed.size > 0 && !passed.has(key)) this.animate(el, [{ zIndex: 1 }, { zIndex: 1 }]);
      }
    }
    for (const [key, { el }] of before) {
      if (after.has(key)) continue;
      el.style.visibility = 'visible';
      this.fade(el, 'out');
    }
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
