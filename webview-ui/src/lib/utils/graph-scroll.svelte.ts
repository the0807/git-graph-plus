import { computeScrollTop, isRowOffscreen, type ScrollAlign } from '../graph-navigation';
import { ROW_HEIGHT, visibleRowRange, X_SCALE, type GraphColumns } from '../graph-viewport';
import { uiStore } from '../stores/ui.svelte';

// Rows of breathing room kept between the selection and the viewport edge when
// stepping with the arrow keys, so context above/below the selection stays visible.
const SCROLL_MARGIN_ROWS = 3;

interface GraphScrollOptions {
  rowCount: () => number;
  /** The row of a shown commit. */
  position: (hash: string) => number | undefined;
  columns: () => GraphColumns;
  leftMargin: () => readonly number[];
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
  readonly range = $derived.by(() => visibleRowRange(this.top, this.height, ROW_HEIGHT, this.options.rowCount()));

  private raf: number | null = null;

  constructor(private readonly options: GraphScrollOptions) {}

  // Bring a row into view when it is off-screen. 'edge' (keyboard stepping)
  // scrolls the minimum amount so the view follows the selection one row at a
  // time; 'center' (search) centers a distant result.
  scrollIntoView(hash: string, align: ScrollAlign): void {
    const { container } = this;
    if (!container) return;
    const idx = this.options.position(hash);
    if (idx === undefined) return;
    // Keep a few rows of breathing room around the selection when stepping.
    // Fewer when little is left of the graph: the margin must not push the row
    // out at the other edge.
    const roomRows = Math.max(0, Math.floor((this.rowsHeight / ROW_HEIGHT - 1) / 2));
    const marginRows = align === 'edge' ? Math.min(SCROLL_MARGIN_ROWS, roomRows) : 0;
    const next = computeScrollTop(idx, ROW_HEIGHT, container.scrollTop, this.rowsHeight, align, marginRows);
    if (next !== null) container.scrollTop = next;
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

  isOffscreen(row: number): boolean {
    return isRowOffscreen(row, ROW_HEIGHT, this.top, this.rowsHeight);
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
      const verticalChanged = st !== this.top;
      this.top = st;
      // Auto-pan horizontally only when the vertical position actually moved, so
      // the user can still scroll horizontally on their own between vertical
      // scrolls.
      if (this.options.columns().horizontalScroll && verticalChanged) this.autoPanHorizontal();
    });
  };

  // In horizontal-scroll mode, keep the message start (the graph's right edge) of the
  // commit at the vertical centre of the viewport aligned to ~1/4 from the left, so
  // the graph sits in the left quarter and the message gets the right three-quarters.
  // Margins are interpolated between adjacent rows so the pan follows smoothly.
  private autoPanHorizontal(): void {
    const { container } = this;
    if (!container) return;
    const leftMargin = this.options.leftMargin();
    const centerY = this.top + this.rowsHeight / 2;
    const f = centerY / ROW_HEIGHT - 0.5; // fractional row index (row i centred at i+0.5)
    const last = this.options.rowCount() - 1;
    if (last < 0) return;
    const i0 = Math.max(0, Math.min(last, Math.floor(f)));
    const i1 = Math.min(last, i0 + 1);
    const t = Math.max(0, Math.min(1, f - i0));
    const m0 = leftMargin[i0] ?? 0;
    const m1 = leftMargin[i1] ?? 0;
    const messageStartX = (m0 + (m1 - m0) * t) * X_SCALE + 4;
    const maxLeft = Math.max(0, this.options.columns().contentWidth - this.width);
    const target = Math.max(0, Math.min(messageStartX - this.width / 4, maxLeft));
    if (Math.abs(container.scrollLeft - target) > 0.5) container.scrollLeft = target;
  }

  /** Read the graph's size. When it got shorter (the details panel opened or
   *  grew) over the selected row, that row is scrolled back into view. */
  handleResize = (): void => {
    const { container } = this;
    if (!container) return;
    const row = uiStore.selectedCommitHash ? this.options.position(uiStore.selectedCommitHash) : undefined;
    const wasVisible = row !== undefined && !isRowOffscreen(row, ROW_HEIGHT, container.scrollTop, this.rowsHeight);
    const before = this.rowsHeight;
    this.height = container.clientHeight;
    this.headerHeight = this.header?.offsetHeight ?? 0;
    this.width = container.clientWidth;
    // Height 0: the webview is behind another tab.
    if (!wasVisible || this.height === 0 || this.rowsHeight >= before) return;
    if ((row + 1) * ROW_HEIGHT > container.scrollTop + this.rowsHeight) this.scrollIntoView(uiStore.selectedCommitHash!, 'edge');
  };

  dispose(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
  }
}
