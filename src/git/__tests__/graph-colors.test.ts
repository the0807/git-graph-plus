import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_GRAPH_COLORS, DEFAULT_LIGHT_GRAPH_COLORS, GRAPH_COLOR_SCHEMES, HEX_COLOR, SCHEME_ROLE_COLORS, lightGraphColors, resolveGraphColors, resolveRoleColors } from '../graph-colors';

interface PackageJson {
  contributes: { configuration: Array<{ properties: Record<string, { enum?: string[] } | undefined> }> };
}

/** WCAG relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two `#rrggbb` colors. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('resolveGraphColors', () => {
  it('returns valid hex colors in order', () => {
    const input = ['#fff', '#123456', '#ABCDEF'];
    expect(resolveGraphColors(input)).toEqual(['#fff', '#123456', '#ABCDEF']);
  });

  it('drops invalid entries (bad hex, non-strings, wrong length)', () => {
    const input = ['#63b0f4', 'red', '#12', '#1234', 123, null, '#73d13d'];
    expect(resolveGraphColors(input)).toEqual(['#63b0f4', '#73d13d']);
  });

  it('falls back to the default palette when input is empty', () => {
    expect(resolveGraphColors([])).toEqual(DEFAULT_GRAPH_COLORS);
  });

  it('falls back to the default palette when every entry is invalid', () => {
    expect(resolveGraphColors(['nope', '#xyz', 42])).toEqual(DEFAULT_GRAPH_COLORS);
  });

  it('falls back to the default palette for non-array input', () => {
    expect(resolveGraphColors(undefined)).toEqual(DEFAULT_GRAPH_COLORS);
    expect(resolveGraphColors('#fff')).toEqual(DEFAULT_GRAPH_COLORS);
    expect(resolveGraphColors(null)).toEqual(DEFAULT_GRAPH_COLORS);
  });

  it('has a default palette for dark and one for light themes, each with 3:1 contrast there', () => {
    expect(DEFAULT_GRAPH_COLORS).toHaveLength(12);
    expect(DEFAULT_LIGHT_GRAPH_COLORS).toHaveLength(12);
    expect(new Set(DEFAULT_LIGHT_GRAPH_COLORS).size).toBe(12);
    for (const color of DEFAULT_GRAPH_COLORS) expect(contrast(color, '#1e1e1e'), color).toBeGreaterThanOrEqual(3);
    for (const color of DEFAULT_LIGHT_GRAPH_COLORS) expect(contrast(color, '#ffffff'), color).toBeGreaterThanOrEqual(3);
  });

  it('takes the light palette only for the default one', () => {
    expect(lightGraphColors(resolveGraphColors([]))).toBe(DEFAULT_LIGHT_GRAPH_COLORS);
    expect(lightGraphColors(resolveGraphColors([], 'highContrast'))).toBeUndefined();
    expect(lightGraphColors(resolveGraphColors(['#123456']))).toBeUndefined();
  });

  it('uses the chosen scheme when no custom colors are set', () => {
    expect(resolveGraphColors([], 'highContrast')).toEqual(GRAPH_COLOR_SCHEMES.highContrast);
    expect(resolveGraphColors(undefined, 'colorblind')).toEqual(GRAPH_COLOR_SCHEMES.colorblind);
    expect(resolveGraphColors(['nope'], 'colorblind')).toEqual(GRAPH_COLOR_SCHEMES.colorblind);
  });

  it('lets custom colors win over the scheme', () => {
    expect(resolveGraphColors(['#123456'], 'highContrast')).toEqual(['#123456']);
  });

  it('falls back to the default scheme for an unknown scheme', () => {
    expect(resolveGraphColors([], 'neon')).toEqual(DEFAULT_GRAPH_COLORS);
    expect(resolveGraphColors([], 'toString')).toEqual(DEFAULT_GRAPH_COLORS);
    expect(resolveGraphColors([], 42)).toEqual(DEFAULT_GRAPH_COLORS);
  });

  it('every built-in palette holds only valid, distinct hex colors', () => {
    for (const palette of Object.values(GRAPH_COLOR_SCHEMES)) {
      expect(palette.every((c) => HEX_COLOR.test(c))).toBe(true);
      expect(new Set(palette.map((c) => c.toLowerCase())).size).toBe(palette.length);
    }
  });

  it('the added schemes keep 3:1 contrast on dark and light backgrounds, role colors included', () => {
    for (const palette of [
      GRAPH_COLOR_SCHEMES.highContrast, GRAPH_COLOR_SCHEMES.colorblind,
      Object.values(SCHEME_ROLE_COLORS.highContrast), Object.values(SCHEME_ROLE_COLORS.colorblind),
    ]) {
      for (const color of palette) {
        expect(contrast(color, '#1e1e1e'), `${color} on dark`).toBeGreaterThanOrEqual(3);
        expect(contrast(color, '#ffffff'), `${color} on light`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('package.json offers exactly the built-in schemes', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '../../../package.json'), 'utf8')) as PackageJson;
    const setting = pkg.contributes.configuration
      .map(section => section.properties['gitGraphPlus.graphColorScheme'])
      .find(p => p !== undefined);
    expect(setting?.enum).toEqual(Object.keys(GRAPH_COLOR_SCHEMES));
  });
});

describe('resolveRoleColors', () => {
  it("gives each scheme's role colors, and the default ones for an unknown scheme", () => {
    expect(resolveRoleColors('colorblind')).toEqual(SCHEME_ROLE_COLORS.colorblind);
    expect(resolveRoleColors('highContrast')).toEqual(SCHEME_ROLE_COLORS.highContrast);
    expect(resolveRoleColors(undefined)).toEqual(SCHEME_ROLE_COLORS.default);
    expect(resolveRoleColors('neon')).toEqual(SCHEME_ROLE_COLORS.default);
  });

  it('keeps the original pill and badge colors in the default scheme', () => {
    expect(SCHEME_ROLE_COLORS.default).toEqual({ source: '#73d13d', target: '#63b0f4', tag: '#f0c040', worktree: '#4caf50' });
  });

  it('gives every scheme distinct, valid role colors', () => {
    for (const roles of Object.values(SCHEME_ROLE_COLORS)) {
      const colors = Object.values(roles);
      expect(colors.every((c) => HEX_COLOR.test(c))).toBe(true);
      expect(new Set(colors).size).toBe(colors.length);
    }
  });
});
