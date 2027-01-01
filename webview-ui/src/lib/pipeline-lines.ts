import type { Diagram } from './pipeline-layout';

// The lines between the cards of a run's diagram, in the look of the Commit
// Graph: one vertical in the middle of a gap for all lines there, as lines
// beside each other look tangled.

export interface CardBox {
  id: string;
  column: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** The height its lines come and go at: the middle of its first row. */
  port: number;
}

/** Where the lines of a card come in. */
export interface DiagramNode {
  card: string;
  x: number;
  y: number;
}

type Point = readonly [x: number, y: number];

const RADIUS = 14;
/** How far a line goes up or down to get past a port, the first that works. */
const DETOURS = [0, 32, -32, 48];
/** Closer than this to a port, it would seem to end there. */
const CLEAR = 12;
const BELOW = 22;
/** Where a line that goes another way leaves the card's height. */
const TURN = 11;

/** A path with its corners rounded. */
function rounded(all: readonly Point[], radius: number): string {
  const points = all.filter(([x, y], i) => i === 0 || Math.hypot(x - all[i - 1][0], y - all[i - 1][1]) > 0.5);
  let d = `M${points[0].join(' ')}`;
  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i];
    /** On the way to a neighbor, where the corner starts or ends. */
    const towards = ([x, y]: Point) => {
      const length = Math.hypot(x - corner[0], y - corner[1]);
      const share = Math.min(radius, length / 2) / length;
      return `${corner[0] + (x - corner[0]) * share} ${corner[1] + (y - corner[1]) * share}`;
    };
    d += `L${towards(points[i - 1])}Q${corner.join(' ')} ${towards(points[i + 1])}`;
  }
  return `${d}L${points.at(-1)!.join(' ')}`;
}

/** `gap`: between two columns. `scale`: of the page's sizes. */
export function diagramLines(boxes: readonly CardBox[], edges: Diagram['edges'], gap: number, scale = 1): { lines: { from: string; to: string; d: string }[]; nodes: DiagramNode[] } {
  const byId = new Map(boxes.map(box => [box.id, box]));

  const pathOf = (from: CardBox, to: CardBox): string => {
    const start: Point = [from.right, from.port];
    const end: Point = [to.left, to.port];
    const first = from.right + gap / 2;
    const last = to.left - gap / 2;
    const level = Math.abs(from.port - to.port) < 2 * scale;
    const draw = (...points: Point[]) => rounded([start, ...points, end], RADIUS * scale);
    if (to.column - from.column === 1) return level ? `M${start.join(' ')}L${end[0]} ${from.port}` : draw([first, from.port], [first, to.port]);
    const between = boxes.filter(box => box.column > from.column && box.column < to.column);
    const detour = DETOURS.find(by => between.every(box => Math.abs(box.port - from.port - by * scale) >= CLEAR * scale));
    if (detour === 0) return level ? `M${start.join(' ')}L${end[0]} ${from.port}` : draw([last, from.port], [last, to.port]);
    const turn = detour === undefined ? first : from.right + TURN * scale;
    const y = detour === undefined ? Math.max(...between.map(box => box.bottom)) + BELOW * scale : from.port + detour * scale;
    return draw([turn, from.port], [turn, y], [last, y], [last, to.port]);
  };

  const lines: { from: string; to: string; d: string }[] = [];
  const reached = new Set<string>();
  for (const { from, to } of edges) {
    const [a, b] = [byId.get(from), byId.get(to)];
    if (!a || !b) continue;
    lines.push({ from, to, d: pathOf(a, b) });
    reached.add(to);
  }
  return {
    lines,
    nodes: [...reached].map((card): DiagramNode => {
      const { left, port } = byId.get(card)!;
      return { card, x: left, y: port };
    }),
  };
}
