// Imported by the webview too, so this module must stay free of vscode and
// Node imports.

/** A `#rgb` or `#rrggbb` color, the forms the color settings accept. */
export const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** The built-in palettes `gitGraphPlus.graphColorScheme` picks from. */
export const GRAPH_COLOR_SCHEMES = {
  default: [
    '#63b0f4', '#73d13d', '#ff7a45', '#b37feb',
    '#f759ab', '#36cfc9', '#ffc53d', '#ff4d4f',
    '#597ef7', '#9254de', '#6a9456', '#f3b6d6',
  ],
  // Spaced well apart (#85), the last two muted, as there is no other hue
  // left between the rest. In the order of the default palette: the first color
  // is mostly the main branch's, which red would make look like an error. This
  // palette and the next keep at least 3:1 contrast on both dark (#1e1e1e) and
  // light (#ffffff) editor backgrounds, since the graph draws on either.
  highContrast: [
    '#4363d8', '#38a745', '#ef6a0c', '#f032e6',
    '#0b9fc0', '#a89200', '#e6194b', '#9a6324',
    '#9d679b', '#007e6a',
  ],
  // Paul Tol's "bright" scheme, kept apart under the common forms of color
  // blindness, with its red, yellow, cyan and purple shifted in lightness to keep
  // that contrast. Its grey is left out: it would read as an unreachable commit.
  colorblind: [
    '#4477aa', '#ee6475', '#228833', '#a2932c', '#179ecb', '#bc3883',
  ],
} satisfies Record<string, string[]>;

export type GraphColorScheme = keyof typeof GRAPH_COLOR_SCHEMES;

/**
 * The default scheme's palette. Its length is the number of color indexes
 * the graph builder hands out; the webview wraps them onto the palette in use.
 */
export const DEFAULT_GRAPH_COLORS: string[] = GRAPH_COLOR_SCHEMES.default;

/**
 * The default palette for a light theme: the same hues, as dark as 3:1 contrast
 * on white takes. One color can't be bright enough on dark and dark enough on
 * white without looking dull on both.
 */
export const DEFAULT_LIGHT_GRAPH_COLORS: string[] = [
  '#4b98db', '#4fa703', '#ef6c35', '#ae7ae6',
  '#f557a9', '#06a39e', '#bb8b00', '#ff4d4f',
  '#597ef7', '#9254de', '#6a9456', '#b484a0',
];

/**
 * Fixed colors that mark what a ref is or does, apart from its lane: the
 * source and target pills of a modal, tag badges and worktree badges. Each
 * scheme has its own set so they hold up beside its palette.
 */
export interface RoleColors {
  source: string;
  target: string;
  tag: string;
  worktree: string;
}

export const SCHEME_ROLE_COLORS: Record<GraphColorScheme, RoleColors> = {
  default: { source: '#73d13d', target: '#63b0f4', tag: '#f0c040', worktree: '#4caf50' },
  // Taken from the high-contrast palette, so they keep its 3:1 contrast too.
  highContrast: { source: '#38a745', target: '#4363d8', tag: '#a89200', worktree: '#0b9fc0' },
  // Kept apart from each other and from the danger red and stash grey under
  // simulated protanopia, deuteranopia and tritanopia.
  colorblind: { source: '#228833', target: '#4477aa', tag: '#c28600', worktree: '#1d99e0' },
};

/** The palette and role colors the webview draws with. */
export interface GraphColorSettings {
  colors: string[];
  /** In place of `colors` in a light theme, where the palette has its own. */
  lightColors?: string[];
  roles: RoleColors;
}

function isGraphColorScheme(value: unknown): value is GraphColorScheme {
  return typeof value === 'string' && Object.hasOwn(GRAPH_COLOR_SCHEMES, value);
}

function schemeOf(raw: unknown): GraphColorScheme {
  return isGraphColorScheme(raw) ? raw : 'default';
}

/**
 * The palette the graph draws with. A custom `gitGraphPlus.graphColors` list
 * wins when it holds at least one valid `#rgb` / `#rrggbb` entry (invalid
 * entries are skipped silently, mirroring compileBranchColorRules); otherwise
 * the palette of `gitGraphPlus.graphColorScheme`, or the default scheme's
 * when that is unknown.
 */
export function resolveGraphColors(rawColors: unknown, rawScheme?: unknown): string[] {
  if (Array.isArray(rawColors)) {
    const colors = rawColors.filter(
      (c): c is string => typeof c === 'string' && HEX_COLOR.test(c),
    );
    if (colors.length > 0) return colors;
  }
  return GRAPH_COLOR_SCHEMES[schemeOf(rawScheme)];
}

/** The palette for a light theme, if the one in use has its own. */
export function lightGraphColors(colors: string[]): string[] | undefined {
  return colors === DEFAULT_GRAPH_COLORS ? DEFAULT_LIGHT_GRAPH_COLORS : undefined;
}

/** The role colors of `gitGraphPlus.graphColorScheme`; a custom palette
 *  doesn't change them. */
export function resolveRoleColors(rawScheme: unknown): RoleColors {
  return SCHEME_ROLE_COLORS[schemeOf(rawScheme)];
}
