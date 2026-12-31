import { isUncommittedRow } from '../../../../src/git/uncommitted';
import { cloudChanged, moveCloud } from '../badge-icons';
import { takeOver } from '../badge-takeover';
import { dotTurns } from '../dot-turns';
import { rowHeight } from '../graph-viewport';
import { motionOff } from '../motion.svelte';
import { clipPath, overtaken, pathWith, rowMorph } from '../row-morph';
import type { GraphScroll } from './graph-scroll.svelte';

const MORPH_MS = 200;

/** Also of what moves in a list (list-motion.svelte.ts). The duration is
 *  --motion-morph in styles/motion.css too, for the badges. */
export const MORPH_TIMING: KeyframeAnimationOptions = { duration: MORPH_MS, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };

const rowsOf = (content: Element) => [...content.querySelectorAll<HTMLElement>('.visible-rows > .commit-row')];
const pinnedOf = (content: Element) => content.querySelector<HTMLElement>('.pinned-row');
const metaOf = (content: Element) => [...content.querySelectorAll<HTMLElement>('.meta-row')];
const linesOf = (content: Element) => content.querySelector<SVGSVGElement>('.graph-lines');
const messageOf = (row: Element) => row.querySelector<HTMLElement>('.col-message');

/** Rows are looked up by these, and must not be found in a copy. */
function dropNames(copy: Element): void {
  for (const el of copy.querySelectorAll('[id], [data-hash]')) {
    el.removeAttribute('id');
    el.removeAttribute('data-hash');
  }
}

/** A badge, the subject or a mark in a row's message, and how far it is from
 *  where the message starts. */
interface MessagePart { el: HTMLElement; left: number }

/** Of a commit that isn't pushed, or not pulled. */
const DOTS = ['local-dot', 'remote-dot'];
const PART_KINDS = ['commit-subject', 'fold-count', ...DOTS];

/** How long a row takes whose dot goes in turn (dot-turns.ts). */
const TURN_MS = 120;

/** What is dimmed in the row of a commit that is on another branch. */
const DIMMED = '.commit-subject, .commit-body, .col-author, .col-hash, .col-date, .pipeline-status';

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
  private old: { content: HTMLElement; pinned: HTMLElement | null; parts: Map<string, MessagePart>[]; top: number; left: number; opacity: string } | null = null;
  private ghost: HTMLElement | null = null;
  private both: HTMLElement | null = null;
  private animations: Animation[] = [];
  /** What to put back at the end. */
  private undos: (() => void)[] = [];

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
    const pinned = pinnedOf(copy);
    pinned?.remove();
    this.old = { content: copy, pinned, parts, top: container.scrollTop, left: container.scrollLeft, opacity: getComputedStyle(content).opacity };
  }

  /** Start moving; call once the new graph is on the page and scrolled. `place`
   *  is where it was scrolled to before any jump that came with it. On the
   *  `sameBranch`, dots that go do so in turn: it was pushed or pulled. */
  start(before: readonly string[], after: readonly string[], place: number, sameBranch: boolean): void {
    const { old, content } = this;
    const { container } = this.scroll;
    this.old = null;
    if (!old || !container || !content) return;
    // A jump went on to other rows, which were not on screen.
    if (Math.abs(container.scrollTop - place) > container.clientHeight) return;
    const morph = rowMorph(before, after);
    // Another repository: nothing moves from the one to the other.
    if (!before.some(hash => morph.keeps(hash) && !isUncommittedRow(hash))) {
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
    const hasDot = (parts: Map<string, MessagePart> | undefined) => DOTS.some(dot => parts?.has(dot));
    const turns = sameBranch ? dotTurns(newRows.map((row, i) => {
      const hash = row.dataset.hash ?? '';
      const y = contentTop + (first + i) * rowHeight() - container.scrollTop;
      return {
        hash,
        dotGoes: morph.keeps(hash) && hasDot(oldParts.get(hash)) && !hasDot(newParts.get(hash)),
        inView: y + rowHeight() > 0 && y < container.clientHeight,
      };
    })) : new Map<string, number>();
    newRows.forEach((row, i) => {
      const y = (first + i) * rowHeight();
      const hash = row.dataset.hash ?? '';
      const turn = turns.get(hash);
      for (const el of [row, metas[i]]) if (el) this.move(el, startOf(y) - y, 0, morph.keeps(hash) ? undefined : 'in', turn);
      const from = oldRows.get(hash);
      const [was, is] = [from && messageOf(from), messageOf(row)];
      if (was && is && was.style.paddingLeft !== is.style.paddingLeft) {
        this.animate(is, [{ paddingLeft: was.style.paddingLeft }, { paddingLeft: is.style.paddingLeft }]);
      }
      if (from && morph.keeps(hash)) {
        this.moveParts(oldParts.get(hash), newParts.get(hash), turn);
        if (turn !== undefined && from.classList.contains('other-branch') && !row.classList.contains('other-branch')) {
          for (const half of [row, metas[i]]) {
            for (const el of half?.querySelectorAll(DIMMED) ?? []) this.animate(el, [{ opacity: 'var(--other-branch-opacity)' }, {}], turn);
          }
        }
      }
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
    const pinned = pinnedOf(content);
    // What goes passes beneath it.
    this.showGhost(old, container, contentTop, pinned ? rowHeight() : 0);
    this.movePinned(old.pinned, pinned);
    [...oldRows].forEach(([hash = '', row], i) => {
      const y = (firstOld + i) * rowHeight();
      for (const el of [row, oldMetas[i]]) {
        if (!el) continue;
        const stays = drawn.has(hash) && morph.keeps(hash);
        // Its badges that go still show.
        if (stays) el.style.visibility = 'hidden';
        if (!stays || el === row) this.move(el, shift, morph.toNew(y) - y, morph.keeps(hash) ? undefined : 'out');
      }
    });
    // Dimmed while a slow filter loaded: it comes back together with the new one.
    if (Number(old.opacity) < 1) this.animate(old.content, [{ opacity: old.opacity }, { opacity: 1, offset: 0.5 }, { opacity: 1 }]);
    oldLines?.remove();
    if (lines && oldLines && !sameLines) {
      const now = this.showLines(content, lines, oldLines, container.scrollLeft - old.left);
      this.moveLines(now, span, startOf, y => y);
      this.moveLines(oldLines, [firstOld * rowHeight(), (firstOld + oldRows.size) * rowHeight()], y => y + shift, morph.toNew);
      // HEAD's dot comes with its badge, unless rows come or go: the lines move with those.
      const sameRows = [...newParts.keys(), ...oldRows.keys()].every(hash => morph.keeps(hash ?? ''));
      const head = newRows.find(row => row.querySelector('.badge-head')) ?? newRows[0];
      const turn = sameRows ? turns.get(head?.dataset.hash ?? '') : undefined;
      this.animate(now, [{ opacity: 0 }, { opacity: 1 }], turn);
      this.animate(oldLines, [{ opacity: Number(old.opacity) }, { opacity: 0 }], turn);
    }
    // Those in turn end later than the others.
    const endOf = (animation: Animation) => Number(animation.effect?.getComputedTiming().endTime ?? 0);
    if (this.animations.length > 0) this.animations.reduce((last, a) => (endOf(a) > endOf(last) ? a : last)).onfinish = () => this.end();
    else this.end();
    // Rows on their way up from below the end must not make the graph longer.
    content.style.overflow = 'clip';
  }

  end(): void {
    for (const animation of this.animations) animation.cancel();
    this.animations = [];
    for (const undo of this.undos) undo();
    this.undos = [];
    this.ghost?.remove();
    this.ghost = null;
    this.both?.remove();
    this.both = null;
    this.old = null;
    if (this.content) this.content.style.overflow = '';
  }

  private showGhost(old: { content: HTMLElement; left: number }, container: HTMLElement, contentTop: number, covered: number): void {
    const ghost = document.createElement('div');
    ghost.className = 'graph-ghost';
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      top: `${container.scrollTop + contentTop + covered}px`,
      left: `${container.scrollLeft}px`,
      width: `${container.clientWidth}px`,
      height: `${Math.max(0, container.clientHeight - contentTop - covered)}px`,
    });
    Object.assign(old.content.style, { top: `${-container.scrollTop - covered}px`, left: `${-old.left}px` });
    dropNames(old.content);
    ghost.append(old.content);
    container.append(ghost);
    this.ghost = ghost;
  }

  /** The row that stays at the top comes from under the header, and goes there. */
  private movePinned(old: HTMLElement | null, now: HTMLElement | null): void {
    if (now && !old) this.move(now, -rowHeight(), 0);
    if (!old || now || !this.ghost) return;
    Object.assign(old.style, { position: 'absolute', top: '0', left: '0', right: '0' });
    dropNames(old);
    this.ghost.append(old);
    this.move(old, 0, -rowHeight());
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

  /** `turn`: when it starts, for what changes in turn with the dots. */
  private animate(el: Element, frames: Keyframe[], turn?: number, duration = TURN_MS): Animation {
    const animation = el.animate(frames, turn === undefined ? { ...MORPH_TIMING, fill: 'forwards' } : { ...MORPH_TIMING, duration, delay: turn, fill: 'both' });
    this.animations.push(animation);
    return animation;
  }

  /** Show an element only once there is room for it, or hide it before that is gone. */
  private fade(el: Element, way: 'in' | 'out', turn?: number): void {
    if (turn !== undefined) this.animate(el, way === 'in' ? [{ opacity: 0 }, {}] : [{}, { opacity: 0 }], turn);
    else this.animate(el, way === 'in'
      ? [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, {}]
      : [{}, { opacity: 0, offset: 0.5 }, { opacity: 0 }]);
  }

  /** Move an element between two offsets. */
  private move(el: Element, from: number, to: number, fade?: 'in' | 'out', turn?: number): void {
    if (from !== 0 || to !== 0) this.animate(el, [{ translate: `0 ${from}px` }, { translate: `0 ${to}px` }]);
    if (fade) this.fade(el, fade, turn);
  }

  /** Within a row that stays: badges come and go, and the rest makes room. */
  private moveParts(before: Map<string, MessagePart> | undefined, after: Map<string, MessagePart> | undefined, turn?: number): void {
    if (!before || !after) return;
    const taken = turn === undefined ? undefined : this.takeOver(before, after, turn);
    const clouds = [...after].flatMap(([key, { el }]) => {
      const old = before.get(key)?.el;
      return old && cloudChanged(el, old) ? [{ el, old }] : [];
    });
    if (clouds.length > 0) this.keepLefts(after, () => {
      for (const { el, old } of clouds) this.undos.push(moveCloud(el, old, (icon, frames) => this.animate(icon, frames, turn)));
    });
    const lefts = (parts: Map<string, MessagePart>) => new Map([...parts].map(([key, { left }]) => [key, left]));
    // A badge goes over those it passes, and they step back meanwhile, or the
    // names would run into each other.
    const passed = overtaken(lefts(before), lefts(after));
    for (const key of passed) {
      this.animate(after.get(key)!.el, [{}, { opacity: 0.3, offset: 0.3 }, { opacity: 0.3, offset: 0.6 }, {}]);
    }
    for (const [key, { el, left }] of after) {
      const from = before.get(key);
      if (key === taken?.now) continue;
      if (!from) this.fade(el, 'in', turn);
      else if (from.left !== left) {
        this.animate(el, [{ translate: `${from.left - left}px` }, { translate: '0px' }], turn, taken && MORPH_MS);
        if (passed.size > 0 && !passed.has(key)) this.animate(el, [{ zIndex: 1 }, { zIndex: 1 }]);
      }
    }
    for (const [key, { el }] of before) {
      if (after.has(key) || key === taken?.old) continue;
      el.style.visibility = 'visible';
      this.fade(el, 'out', turn);
    }
  }

  /** `change` has a badge start with another width, and what is after it elsewhere. */
  private keepLefts(parts: Map<string, MessagePart>, change: () => void): void {
    const before = [...parts.values()].map(part => ({ part, left: part.el.offsetLeft }));
    change();
    for (const { part, left } of before) part.left += part.el.offsetLeft - left;
  }

  /** The current branch's badge comes in the place of the remote's, as after a
   *  pull: it starts as that looks, and fills as on a checkout. Returns their keys. */
  private takeOver(before: Map<string, MessagePart>, after: Map<string, MessagePart>, turn: number): { old: string; now: string } | undefined {
    const now = [...after.keys()].find(key => !before.has(key) && after.get(key)!.el.classList.contains('badge-head'));
    const old = now && [...before.keys()].find(key => key.endsWith(`/${now}`) && !after.has(key) && before.get(key)!.el.classList.contains('ref-badge'));
    if (!now || !old) return undefined;
    const [from, to] = [before.get(old)!, after.get(now)!];
    this.keepLefts(after, () => this.undos.push(takeOver({
      badge: to.el, old: from.el, prefix: old.slice(0, -now.length), delay: turn, duration: MORPH_MS,
      animate: (el, frames) => this.animate(el, frames, turn, MORPH_MS),
    })));
    if (from.left !== to.left) this.animate(to.el, [{ translate: `${from.left - to.left}px` }, { translate: '0px' }], turn, MORPH_MS);
    // One goes at the moment the other comes: they look the same then.
    from.el.style.visibility = 'visible';
    this.animations.push(
      from.el.animate([{ opacity: 0 }, { opacity: 0 }], { delay: turn, duration: 1, fill: 'forwards' }),
      to.el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: turn }),
    );
    return { old, now };
  }

  private moveLines(svg: SVGSVGElement, [top, bottom]: readonly [number, number], from: (y: number) => number, to: (y: number) => number): void {
    for (const path of svg.querySelectorAll('path')) {
      const clipped = clipPath(path.getAttribute('d') ?? '', top, bottom);
      const [still, start, end] = [(y: number) => y, from, to].map(y => pathWith(clipped, y));
      // One that stays in its place on screen can still be off where it was drawn.
      if (start !== still || end !== still) this.animate(path, [{ d: `path("${start}")` }, { d: `path("${end}")` }]);
    }
    for (const dot of svg.querySelectorAll('circle, text')) {
      const y = Number(dot.getAttribute('cy') ?? dot.getAttribute('y'));
      this.move(dot, from(y) - y, to(y) - y);
    }
  }
}
