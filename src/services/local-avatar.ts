import { createHash } from 'crypto';

// Pixel-face generator for `gitGraphPlus.avatars: "local"` (and, in online
// mode, for people with no Gravatar), based on the one
// proposed in PR #76 by @BenLocal. Everything is derived from a hash of the
// email, so the same person always gets the same face, nothing goes over the
// network, and the email itself never ends up in the image.

const BACKGROUNDS = ['#5b8def', '#9b72cf', '#45a675', '#d17b49', '#d05f7a', '#4f9da6'];
const SKIN_TONES = ['#f6d0a9', '#e8b482', '#c9855b', '#9b5d3f', '#70422f'];
const HAIR_COLORS = ['#2d211b', '#51352a', '#7a4d2a', '#c28a45', '#25282f'];
const SHIRT_COLORS = ['#f05d5e', '#4f86f7', '#43aa8b', '#f6bd60', '#8e6ccf'];

const HAIR_STYLES = [
  'M2 1h4v1H2zM1 2h1v2H1zM6 2h1v2H6z',
  'M1 1h5v1h1v2H6V3H5V2H4v1H2v1H1z',
  'M2 1h4v1h1v1H5V2H4v1H2v1H1V2h1z',
  'M1 1h6v2H6V2H5v1H3V2H2v2H1z',
];
const EYES = [
  'M2 4h1v1H2zM5 4h1v1H5z',
  'M2 4h2v1H2zM5 4h1v1H5z',
  'M2 4h1v1H2zM4 4h2v1H4z',
];
const MOUTHS = [
  'M3 6h2v1H3z',
  'M2 6h1v1h3V6h1v1H6v1H3V7H2z',
  'M3 6h1v1h1V6h1v1H5v1H4V7H3z',
];

function pick<T>(values: readonly T[], byte: number): T {
  return values[byte % values.length];
}

/** A deterministic 8x8 pixel-art face for the email, as an SVG data URI. */
export function localAvatar(email: string, size: number): string {
  const b = createHash('sha256').update(email.trim().toLowerCase()).digest();
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 8 8" shape-rendering="crispEdges">` +
    `<path fill="${pick(BACKGROUNDS, b[0])}" d="M0 0h8v8H0z"/>` +
    `<path fill="${pick(SHIRT_COLORS, b[3])}" d="M1 8V7h1V6h4v1h1v1z"/>` +
    `<path fill="${pick(SKIN_TONES, b[1])}" d="M2 2h4v1h1v3H6v1H2V6H1V3h1z"/>` +
    `<path fill="${pick(HAIR_COLORS, b[2])}" d="${pick(HAIR_STYLES, b[4])}"/>` +
    `<path fill="#25282f" d="${pick(EYES, b[5])}${pick(MOUTHS, b[6])}"/>` +
    '</svg>';
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}
