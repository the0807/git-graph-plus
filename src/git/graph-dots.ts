import type { GraphDotData } from './types';

/** What only some dots have. */
type DotMarks = Partial<Omit<GraphDotData, 'center' | 'color'>>;

/**
 * The dots of a graph by column, one per commit in the same order. As an object
 * each, those of a long history took a good part of the time to send a graph to
 * the webview.
 */
export interface GraphDots {
  x: number[];
  color: number[];
  /** By row. */
  marks: Record<number, DotMarks>;
}

export const NO_DOTS: Readonly<GraphDots> = { x: [], color: [], marks: {} };

/** Whether a dot has no marks. Most have none, and taking those apart is slow. */
const isPlain = (dot: GraphDotData): boolean => {
  if (dot.type !== 'default') return false;
  for (const key in dot) {
    if (key !== 'center' && key !== 'color' && key !== 'type' && dot[key as keyof GraphDotData] !== undefined) return false;
  }
  return true;
};

export function packDots(dots: readonly GraphDotData[]): GraphDots {
  const packed: GraphDots = { x: [], color: [], marks: {} };
  for (let row = 0; row < dots.length; row++) {
    const dot = dots[row];
    packed.x.push(dot.center.x);
    packed.color.push(dot.color);
    if (isPlain(dot)) continue;
    const { center: _center, color: _color, type, ...others } = dot;
    packed.marks[row] = type === 'default' ? others : { type, ...others };
  }
  return packed;
}

/** The dot of the commit in `row`, which is in the middle of it. */
export function dotAt({ x, color, marks }: GraphDots, row: number): GraphDotData | undefined {
  if (row < 0 || row >= x.length) return undefined;
  return { center: { x: x[row], y: row + 0.5 }, color: color[row], type: 'default', ...marks[row] };
}
