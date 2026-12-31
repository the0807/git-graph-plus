import type { GraphPathData } from './types';

// Used by the webview too, so this module must stay free of vscode and Node
// imports.

/** The grid of the lanes in the graph's own units: the first is at LANE_START. */
export const LANE_START = -2;
export const LANE_WIDTH = 12;
/** A point is at the middle of a row or between two. */
const ROW_STEP = 0.5;

type PathMarks = Partial<Omit<GraphPathData, 'points' | 'color'>>;

/**
 * The lines of a graph by column. A wide history has millions of points, each
 * near the one before: written as steps from there, in base 64 digits as in a
 * source map, most take two characters, a fifth of what they do as numbers.
 */
export interface GraphPaths {
  /** The points of each line, with a space between two lines. */
  points: string;
  /** The rows each line is in, first to last. */
  from: number[];
  to: number[];
  color: number[];
  /** By the line's place. */
  marks: Record<number, PathMarks>;
}

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const CODES = Uint8Array.from(DIGITS, digit => digit.charCodeAt(0));
const VALUES = new Uint8Array(128);
CODES.forEach((code, value) => { VALUES[code] = value; });
const SPACE = 32;
/** A step has at most seven digits: 5 of its 32 bits in each. */
const MAX_DIGITS = 7;

export function packPaths(paths: readonly GraphPathData[]): GraphPaths {
  const packed: Omit<GraphPaths, 'points'> = { from: [], to: [], color: [], marks: {} };
  let bytes = new Uint8Array(1 << 12);
  let at = 0;
  paths.forEach(({ points, color, colorOverride, unreachable }, i) => {
    const needed = at + points.length * MAX_DIGITS + 1;
    if (needed > bytes.length) {
      const larger = new Uint8Array(Math.max(needed, bytes.length * 2));
      larger.set(bytes);
      bytes = larger;
    }
    if (i > 0) bytes[at++] = SPACE;
    let lane = 0, y = 0;
    for (let k = 0; k < points.length; k++) {
      let step: number;
      if (k % 2 === 0) {
        const next = Math.round((points[k] - LANE_START) / LANE_WIDTH);
        step = next - lane;
        lane = next;
      } else {
        const next = Math.round(points[k] / ROW_STEP);
        step = next - y;
        y = next;
      }
      // The sign is the lowest bit.
      let rest = step < 0 ? (-step << 1) | 1 : step << 1;
      while (rest > 31) {
        bytes[at++] = CODES[(rest & 31) | 32];
        rest >>>= 5;
      }
      bytes[at++] = CODES[rest];
    }
    packed.from.push(points[1] ?? 0);
    packed.to.push(points[points.length - 1] ?? 0);
    packed.color.push(color);
    if (colorOverride !== undefined || unreachable) {
      packed.marks[i] = { ...(colorOverride !== undefined && { colorOverride }), ...(unreachable && { unreachable }) };
    }
  });
  return { points: new TextDecoder().decode(bytes.subarray(0, at)), ...packed };
}

/** The points of one line: x and y in turn. */
export function unpackPoints(packed: string): number[] {
  const points: number[] = [];
  let lane = 0, y = 0, value = 0, shift = 0;
  for (let i = 0; i < packed.length; i++) {
    const digit = VALUES[packed.charCodeAt(i)];
    value |= (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
      continue;
    }
    const step = value & 1 ? -(value >>> 1) : value >>> 1;
    if (points.length % 2 === 0) points.push(LANE_START + (lane += step) * LANE_WIDTH);
    else points.push((y += step) * ROW_STEP);
    value = shift = 0;
  }
  return points;
}
