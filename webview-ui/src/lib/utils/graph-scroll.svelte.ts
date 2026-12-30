import { computeScrollTop, isRowOffscreen, type ScrollAlign } from '../graph-navigation';
import { rowHeight, visibleRowRange, messageX, type GraphColumns } from '../graph-viewport';
import { rowShift } from '../row-shift';
import { graphViewStore } from '../stores/graph-view';
import { uiStore } from '../stores/ui.svelte';
import { motionOff } from '../motion.svelte';
import { rememberView } from '../view-memory';

// Rows of breathing room kept between the selection and the viewport edge when
// stepping with the arrow keys, so context above/below the selection stays visible.
const SCROLL_MARGIN_ROWS = 3;

// A jump goes straight to within this distance of its row and glides the rest:
// it shows which way the graph moved, without drawing the rows in between.
const GLIDE_ROWS = 16;
const GLIDE_MS = 500;

// Scrolled sideways by this much, the graph is where the user wants it. Less is
// what a scroll down on a trackpad strays.
const LEAVE_PX = 40;
const FOLLOW_MS = 200;

interface GraphScrollOptions {
  rowCount: () => number;
  /** The commit shown in a row. */
  hashAt: (row: number) => string | undefined;
  /** The row of a shown commit. */
  position: (hash: string) => number | undefined;
  columns: () => GraphColumns;
  leftMargin: () => readonly number[];
  /** How many of the first rows stay in view, over those that scroll. */
  pinnedRows: () => number;
  /** Whether a wide graph moves sideways to keep the messages in view. */
  following: () => boolean;
  /** The user scrolled a graph that does so sideways. */
  onLeave: () => void;
  /** Once per animation frame while scrolling, before the position is taken. */
  onFrame: () => void;
}

/** Where the graph is scrolled to and which of its rows are on screen. */
export class GraphScroll {
  container = $state<HTMLDivElement>();
  header = $state<HTMLDivElement>();
  top = $state(0);
  height = $state(600);
  width = $state(800);
  private headerHeight = $state(0);
  // The column header sticks to the top of the scrolling container, so rows
  // only show in the height below it: a row in the bottom band of that size
  // is out of sight though it lies within clientHeight.
  readonly rowsHeight = $derived(Math.max(0, this.height - this.headerHeight));
  /** The rendered rows. */
  readonly range = $derived.by(() => visibleRowRange(this.top, this.height, rowHeight(), this.options.rowCount()));

  private raf: number | null = null;
  private glideRaf: number | null = null;
  /** Where the glide under way ends, and where its last frame scrolled to. */
  private glide = { end: 0, last: 0 };
  /** scrollTop before the rows changed: the browser cuts it in a shorter list. */
  private topBefore = 0;
  /** The rows changed while the graph had no layout to scroll. */
  private restoreWhenShown = false;
  /** Where the graph was last moved to for the messages: the scrollTop it was for, and the scrollLeft. */
  private followed = { top: 0, left: 0 };
  private followRaf: number | null = null;

  constructor(private readonly options: GraphScrollOptions) {}

  // Bring a row into view when it is off-screen. 'edge' (keyboard stepping)
  // scrolls the minimum amount so the view follows the selection one row at a
  // time; 'center' (search) centers a distant result, gliding the last rows.
  scrollIntoView(hash: string, align: ScrollAlign): void {
    const { container } = this;
    if (!container) return;
    const idx = this.options.position(hash);
    if (idx === undefined) return;
    // Keep a few rows of breathing room around the selection when stepping.
    // Fewer when little is left of the graph: the margin must not push the row
    // out at the other edge.
    const covered = this.coveredFor(idx);
    const height = this.rowsHeight - covered;
    const roomRows = Math.max(0, Math.floor((height / rowHeight() - 1) / 2));
    const marginRows = align === 'edge' ? Math.min(SCROLL_MARGIN_ROWS, roomRows) : 0;
    const next = computeScrollTop(idx, rowHeight(), container.scrollTop + covered, height, align, marginRows);
    if (next === null) return;
    this.stopGlide();
    if (align === 'center') this.glideTo(container, next - covered);
    else container.scrollTop = next - covered;
  }

  // Not scrollTo({ behavior: 'smooth' }): the sideways pan sets scrollLeft
  // meanwhile, and the browser ends a smooth scroll on that.
  private glideTo(container: HTMLDivElement, target: number): void {
    const from = container.scrollTop;
    container.scrollTop = target;
    // Read back: the browser keeps it within the scrollable range.
    const end = container.scrollTop;
    if (motionOff() || end === from) return;
    const distance = Math.max(-GLIDE_ROWS * rowHeight(), Math.min(GLIDE_ROWS * rowHeight(), end - from));
    container.scrollTop = end - distance;
    this.glide = { end, last: container.scrollTop };
    let started: number | null = null;
    const step = (now: number): void => {
      this.glideRaf = null;
      // Scrolled by something else, such as the wheel: leave it there.
      if (Math.abs(container.scrollTop - this.glide.last) > 1) return;
      started ??= now;
      const left = Math.max(0, 1 - (now - started) / GLIDE_MS);
      // Only slows down: a slow start right after the leap looks like a hitch.
      container.scrollTop = this.glide.end - distance * left ** 2;
      this.glide.last = container.scrollTop;
      if (left > 0) this.glideRaf = requestAnimationFrame(step);
    };
    this.glideRaf = requestAnimationFrame(step);
  }

  private stopGlide(): void {
    if (this.glideRaf !== null) cancelAnimationFrame(this.glideRaf);
    this.glideRaf = null;
  }

  /** Center a row now. False when there is no layout to scroll yet: a webview
   *  behind another tab has height 0 and ignores scrollTop. */
  center(hash: string): boolean {
    const height = this.container?.clientHeight ?? 0;
    if (height === 0) return false;
    // A reveal also opens the bottom panel, shrinking the graph before the
    // ResizeObserver reports it; center against the real height, not a stale one.
    this.height = height;
    this.headerHeight = this.header?.offsetHeight ?? 0;
    this.scrollIntoView(hash, 'center');
    return true;
  }

  // Kept while scrolling, as the element is gone by the time the graph unmounts.
  private saveAnchor(): void {
    const row = Math.floor(this.top / rowHeight());
    const hash = row > 0 ? this.options.hashAt(row) : undefined;
    graphViewStore.anchor = hash === undefined ? null : { hash, offset: this.top - row * rowHeight() };
    rememberView();
  }

  /** Scroll back to where the graph was when it was last on the page. */
  restore(): void {
    const { anchor } = graphViewStore;
    const row = anchor ? this.options.position(anchor.hash) : undefined;
    if (!this.container || !anchor || row === undefined) return;
    this.container.scrollTop = row * rowHeight() + anchor.offset;
    this.top = this.container.scrollTop;
  }

  /** Call before the page shows other rows, and keepPlace after. */
  notePlace(): void {
    this.topBefore = this.container?.scrollTop ?? 0;
  }

  /** The rows were `before`: keep the one at the top of the view in its place.
   *  At the top of the graph new rows push the others down, to be seen. */
  keepPlace(before: readonly { hash: string }[]): void {
    const { container, topBefore } = this;
    if (!container) return;
    if (container.clientHeight === 0) { this.restoreWhenShown = true; return; }
    // The first ones: to where the page was before it was loaded again.
    if (before.length === 0) { this.restore(); return; }
    if (topBefore < rowHeight()) return;
    const shift = rowShift(before, Math.floor(topBefore / rowHeight()), this.options.position);
    const target = shift === null ? 0 : topBefore + shift * rowHeight();
    if (target === container.scrollTop) return;
    container.scrollTop = target;
    this.top = container.scrollTop;
    this.saveAnchor();
    // A glide under way goes on, to the same row.
    this.glide.end += target - topBefore;
    this.glide.last = this.top;
  }

  isOffscreen(row: number): boolean {
    return this.isOffscreenAt(row, this.top);
  }

  private isOffscreenAt(row: number, top: number): boolean {
    if (row < this.options.pinnedRows()) return false;
    const covered = this.coveredFor(row);
    return isRowOffscreen(row, rowHeight(), top + covered, this.rowsHeight - covered);
  }

  /** The height at the top of the view where a row is out of sight, under the pinned ones. */
  private coveredFor(row: number): number {
    const pinned = this.options.pinnedRows();
    return row < pinned ? 0 : pinned * rowHeight();
  }

  // Coalesce scroll events into one update per animation frame. High-refresh
  // displays fire scroll 100+ times/sec; without this every event synchronously
  // pushed a new position, re-running everything that depends on it far more
  // often than the screen can repaint.
  handleScroll = (): void => {
    if (this.raf !== null) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = null;
      const { container } = this;
      if (!container) return;
      // In the frame, not per scroll event: reading scrollHeight forces a layout.
      this.options.onFrame();
      const st = container.scrollTop;
      this.top = st;
      this.saveAnchor();
      this.followMessages(container);
    });
  };

  private followMessages(container: HTMLDivElement): void {
    if (this.followRaf !== null || !this.options.columns().horizontalScroll || !this.options.following()) return;
    // A narrower graph moves its end to the left by itself.
    const left = Math.min(this.followed.left, this.maxLeft());
    if (Math.abs(container.scrollLeft - left) > LEAVE_PX) { this.options.onLeave(); return; }
    if (this.top === this.followed.top) return;
    const target = this.messagesLeft();
    if (Math.abs(container.scrollLeft - target) > 0.5) container.scrollLeft = target;
    this.followed = { top: this.top, left: container.scrollLeft };
  }

  /** Move to the messages now, as when the user asks to follow them again. */
  follow(): void {
    const { container } = this;
    if (!container || !this.options.columns().horizontalScroll) return;
    this.stopFollow();
    const from = container.scrollLeft;
    container.scrollLeft = this.messagesLeft();
    const end = container.scrollLeft;
    this.followed = { top: this.top, left: end };
    if (motionOff() || end === from) return;
    // As for a jump: straight to near it, and only the rest is seen.
    const distance = Math.max(-this.width / 2, Math.min(this.width / 2, end - from));
    container.scrollLeft = end - distance;
    let started: number | null = null;
    const step = (now: number): void => {
      started ??= now;
      const rest = Math.max(0, 1 - (now - started) / FOLLOW_MS);
      container.scrollLeft = end - distance * rest ** 2;
      this.followRaf = rest > 0 ? requestAnimationFrame(step) : null;
    };
    this.followRaf = requestAnimationFrame(step);
  }

  private stopFollow(): void {
    if (this.followRaf !== null) cancelAnimationFrame(this.followRaf);
    this.followRaf = null;
  }

  private maxLeft(): number {
    return Math.max(0, this.options.columns().contentWidth - this.width);
  }

  // The scrollLeft that has the message start (the graph's right edge) of the
  // commit at the vertical centre of the viewport at `messageStart`.
  // Margins are interpolated between adjacent rows so the pan follows smoothly.
  private messagesLeft(): number {
    const leftMargin = this.options.leftMargin();
    const centerY = this.top + this.rowsHeight / 2;
    const f = centerY / rowHeight() - 0.5; // fractional row index (row i centred at i+0.5)
    const last = this.options.rowCount() - 1;
    if (last < 0) return 0;
    const i0 = Math.max(0, Math.min(last, Math.floor(f)));
    const i1 = Math.min(last, i0 + 1);
    const t = Math.max(0, Math.min(1, f - i0));
    const m0 = leftMargin[i0] ?? 0;
    const m1 = leftMargin[i1] ?? 0;
    const messageStartX = messageX(m0 + (m1 - m0) * t);
    return Math.max(0, Math.min(messageStartX - this.options.columns().messageStart, this.maxLeft()));
  }

  /** Read the graph's size. When it got shorter (the details panel opened or
   *  grew) over the selected row, that row is scrolled back into view. */
  handleResize = (): void => {
    const { container } = this;
    if (!container) return;
    const row = uiStore.selectedCommitHash ? this.options.position(uiStore.selectedCommitHash) : undefined;
    const wasVisible = row !== undefined && !this.isOffscreenAt(row, container.scrollTop);
    const before = this.rowsHeight;
    this.height = container.clientHeight;
    this.headerHeight = this.header?.offsetHeight ?? 0;
    this.width = container.clientWidth;
    if (this.restoreWhenShown && this.height > 0) {
      this.restoreWhenShown = false;
      this.restore();
    }
    // A jump under way ends at its row, for the height it already read.
    if (this.glideRaf !== null) return;
    // Height 0: the webview is behind another tab.
    if (!wasVisible || row < this.options.pinnedRows() || this.height === 0 || this.rowsHeight >= before) return;
    if ((row + 1) * rowHeight() > container.scrollTop + this.rowsHeight) this.scrollIntoView(uiStore.selectedCommitHash!, 'edge');
  };

  dispose(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.stopGlide();
    this.stopFollow();
  }
}
