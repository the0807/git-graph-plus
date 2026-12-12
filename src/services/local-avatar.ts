import { createHash } from 'crypto';

// Pixel-face generator for `gitGraphPlus.avatars: "local"` (and, in online
// mode, for people with no Gravatar), based on the one
// proposed in PR #76 by @BenLocal. Everything is derived from a hash of the
// email, so the same person always gets the same face, nothing goes over the
// network, and the email itself never ends up in the image.
//
// Drawn on a 10x10 grid so the face is symmetric around x = 5: eyes in
// columns 3 and 6, mouth in columns 4-5.

const BACKGROUNDS = [
  '#5b8def', '#9b72cf', '#45a675', '#d17b49', '#d05f7a', '#4f9da6',
  '#3fa3c9', '#6c6cd8', '#c062b0', '#7fa83f', '#6f7f8f',
];
const SKIN_TONES = ['#f6d0a9', '#e8b482', '#c9855b', '#a96a48', '#83503a'];
const HAIR_COLORS = [
  '#2d211b', '#51352a', '#7a4d2a', '#c28a45', '#25282f',
  '#a8432f', '#e3c07a', '#9aa0a8',
  // an occasional dyed colour
  '#e07aa8', '#4f9fe0',
];
const SHIRT_COLORS = [
  '#f05d5e', '#4f86f7', '#43aa8b', '#f6bd60', '#8e6ccf',
  '#3fb8c4', '#e58a4b', '#ef7fb0', '#f2f2f2', '#3a3f4b',
];

/** Hue in degrees and saturation (0-1) of a #rrggbb colour. */
function hueSat(hex: string): [number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const c = max - min;
  const l = (max + min) / 2;
  const s = c === 0 ? 0 : c / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (c !== 0) {
    if (max === r) h = ((g - b) / c) % 6;
    else if (max === g) h = (b - r) / c + 2;
    else h = (r - g) / c + 4;
  }
  return [(h * 60 + 360) % 360, s];
}

/** Two saturated colours close in hue melt into each other (blue shirt on blue). */
function clashes(a: string, b: string): boolean {
  const [ha, sa] = hueSat(a);
  const [hb, sb] = hueSat(b);
  if (sa < 0.25 || sb < 0.25) return false;
  const d = Math.abs(ha - hb);
  return Math.min(d, 360 - d) < 30;
}

const FEATURE = '#1d1714';
const BLUSH = '#ff7f86';
const TONGUE = '#e46a76';

type Rect = readonly [x: number, y: number, w: number, h: number];

const FACE: Rect[] = [[2, 2, 6, 1], [1, 3, 8, 4], [2, 7, 6, 1]];
const SHIRT: Rect[] = [[2, 8, 6, 1], [1, 9, 8, 1]];

const HAIR_STYLES: Rect[][] = [
  // short
  [[2, 1, 6, 1], [1, 2, 1, 2], [8, 2, 1, 2]],
  // swept fringe
  [[2, 1, 7, 1], [1, 2, 5, 1], [7, 2, 2, 1], [1, 3, 1, 1], [8, 3, 1, 1]],
  // bowl cut
  [[2, 1, 6, 1], [1, 2, 8, 1], [1, 3, 1, 2], [8, 3, 1, 2]],
  // long, parted in the middle
  [[2, 1, 6, 1], [1, 2, 3, 1], [6, 2, 3, 1], [1, 3, 1, 5], [8, 3, 1, 5]],
  // quiff
  [[3, 0, 4, 1], [2, 1, 6, 1], [1, 2, 1, 2], [8, 2, 1, 2]],
  // messy
  [[2, 1, 6, 1], [1, 2, 3, 1], [6, 2, 3, 1], [1, 3, 1, 1], [8, 3, 1, 1], [5, 2, 1, 1]],
  // fringe swept the other way
  [[1, 1, 7, 1], [5, 2, 5, 1], [1, 2, 2, 1], [8, 3, 1, 1], [1, 3, 1, 1]],
  // afro
  [[2, 0, 6, 1], [1, 1, 8, 1], [0, 2, 10, 1], [0, 3, 1, 3], [9, 3, 1, 3], [1, 3, 1, 1], [8, 3, 1, 1]],
  // pigtails (low enough to survive the round crop)
  [[2, 1, 6, 1], [1, 2, 8, 1], [1, 3, 1, 1], [8, 3, 1, 1], [0, 4, 1, 3], [9, 4, 1, 3]],
  // mohawk
  [[4, 0, 2, 1], [3, 1, 4, 1], [4, 2, 2, 1]],
  // buzz cut
  [[2, 2, 6, 1], [1, 3, 1, 1], [8, 3, 1, 1]],
  // long with straight bangs
  [[2, 1, 6, 1], [1, 2, 8, 1], [1, 3, 1, 5], [8, 3, 1, 5]],
];
const SUNGLASSES: Rect[] = [[2, 4, 2, 2], [6, 4, 2, 2], [4, 4, 2, 1]];
const BEARD: Rect[] = [[1, 5, 1, 2], [8, 5, 1, 2], [2, 7, 6, 1]];
const EYES: Rect[] = [[3, 4, 1, 1], [6, 4, 1, 1]];
const MOUTHS: readonly { dark: Rect[]; tongue?: Rect[] }[] = [
  { dark: [[4, 6, 2, 1]] },                                   // neutral
  { dark: [[3, 6, 1, 1], [6, 6, 1, 1], [4, 7, 2, 1]] },       // smile
  { dark: [[4, 6, 2, 1]], tongue: [[4, 7, 2, 1]] },           // open, tongue out
];
const CHEEKS: Rect[] = [[2, 5, 1, 1], [7, 5, 1, 1]];

function pick<T>(values: readonly T[], byte: number): T {
  return values[byte % values.length];
}

function path(fill: string, rects: readonly Rect[], extra = ''): string {
  const d = rects.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}H${x}z`).join('');
  return `<path fill="${fill}"${extra} d="${d}"/>`;
}

/** A deterministic 10x10 pixel-art face for the email, as an SVG data URI. */
export function localAvatar(email: string, size: number): string {
  const b = createHash('sha256').update(email.trim().toLowerCase()).digest();
  const bg = b[0] % BACKGROUNDS.length;
  const shirts = SHIRT_COLORS.filter((c) => !clashes(c, BACKGROUNDS[bg]));
  const hairs = HAIR_COLORS.filter((c) => !clashes(c, BACKGROUNDS[bg]));
  const skin = pick(SKIN_TONES, b[1]);
  const hair = pick(hairs, b[2]);
  // About 1 in 8 wears sunglasses and 1 in 8 has a beard; both keep the
  // neutral mouth, which is the only one that stays clear of them.
  const extra = b[7] % 8;
  const sunglasses = extra === 0;
  const beard = extra === 1;
  const mouth = sunglasses || beard ? MOUTHS[0] : pick(MOUTHS, b[6]);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 10 10" shape-rendering="crispEdges">` +
    `<path fill="${BACKGROUNDS[bg]}" d="M0 0h10v10H0z"/>` +
    path(pick(shirts, b[3]), SHIRT) +
    path(skin, FACE) +
    (beard ? path(hair, BEARD) : '') +
    path(hair, pick(HAIR_STYLES, b[4])) +
    (b[5] % 3 === 0 && !beard ? path(BLUSH, CHEEKS, ' fill-opacity=".6"') : '') +
    path(FEATURE, [...(sunglasses ? SUNGLASSES : EYES), ...mouth.dark]) +
    (mouth.tongue ? path(TONGUE, mouth.tongue) : '') +
    '</svg>';
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}
