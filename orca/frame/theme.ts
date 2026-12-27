// The webview is styled with VS Code's theme variables. Orca gives a frame
// its own (`--orca-*`), which follow its light and dark theme.

/** VS Code variable -> Orca variable. */
const FROM_ORCA: Record<string, string> = {
  'font-family': 'font-sans',
  'editor-font-family': 'font-mono',
  'foreground': 'foreground',
  'descriptionForeground': 'muted-foreground',
  'errorForeground': 'destructive',
  'focusBorder': 'ring',
  // Not `background`, the canvas behind everything: a theme can give its editors
  // another color (`--editor-surface`), which Orca doesn't tell a frame. Its
  // cards are the nearest.
  'editor-background': 'card',
  'sideBar-background': 'card',
  'panel-border': 'border',
  'editorWidget-background': 'popover',
  'editorWidget-border': 'border',
  'editorHoverWidget-background': 'popover',
  'editorHoverWidget-foreground': 'popover-foreground',
  'editorHoverWidget-border': 'border',
  'textCodeBlock-background': 'muted',
  'menu-background': 'popover',
  'menu-foreground': 'popover-foreground',
  'menu-border': 'border',
  'menu-selectionBackground': 'accent',
  'menu-selectionForeground': 'accent-foreground',
  'button-secondaryBackground': 'secondary',
  'button-secondaryForeground': 'secondary-foreground',
  'button-secondaryHoverBackground': 'accent',
  'badge-background': 'secondary',
  'badge-foreground': 'secondary-foreground',
  'input-background': 'secondary',
  'input-foreground': 'foreground',
  'input-border': 'input',
  'input-placeholderForeground': 'muted-foreground',
  'list-hoverBackground': 'accent',
  'toolbar-hoverBackground': 'accent',
  'toolbar-activeBackground': 'accent',
};

/** Colors Orca has no variable for: VS Code's own defaults. The button's are
 *  here too: the webview marks what is selected or checked with them, and
 *  Orca's own `primary` is its text color, on which a white check mark is
 *  lost. A selected row is a tint of it: Orca's `accent` is the gray of a
 *  hovered one. */
const DARK: Record<string, string> = {
  'button-background': '#0078d4',
  'button-foreground': '#ffffff',
  'button-hoverBackground': '#026ec1',
  'list-activeSelectionBackground': 'color-mix(in srgb, var(--vscode-button-background) 50%, transparent)',
  'list-activeSelectionForeground': '#ffffff',
  'textLink-foreground': '#4daafc',
  'textLink-activeForeground': '#4daafc',
  'scrollbarSlider-background': 'rgba(121, 121, 121, 0.4)',
  'scrollbarSlider-hoverBackground': 'rgba(100, 100, 100, 0.7)',
};
const LIGHT: Record<string, string> = {
  'button-background': '#005fb8',
  'button-hoverBackground': '#0258a8',
  'list-activeSelectionBackground': 'color-mix(in srgb, var(--vscode-button-background) 20%, transparent)',
  'list-activeSelectionForeground': 'var(--orca-foreground)',
  'textLink-foreground': '#005fb8',
  'textLink-activeForeground': '#005fb8',
  'scrollbarSlider-background': 'rgba(100, 100, 100, 0.4)',
  // The fallbacks in tokens.css are for a dark background.
  'charts-orange': '#b35900',
  'charts-green': '#2e7d32',
  'charts-yellow': '#8f6200',
  'charts-red': '#c72e2e',
  'charts-purple': '#652d90',
};

/** Used in place of the blue where the theme's `primary` has a hue. */
const OWN_ACCENT: Record<string, string> = {
  'button-background': 'var(--orca-primary)',
  'button-foreground': 'var(--orca-primary-foreground)',
  'button-hoverBackground': 'color-mix(in srgb, var(--orca-primary) 85%, var(--orca-foreground))',
};

/** Whether a color (0-255 each) is more than a tinted white, gray or black. */
export const hasHue = (rgb: readonly number[]): boolean => Math.max(...rgb) - Math.min(...rgb) >= 40;

const rule = (selector: string, values: Record<string, string>) =>
  `${selector}{${Object.entries(values).map(([name, value]) => `--vscode-${name}:${value};`).join('')}}`;

export function themeCss(): string {
  const mapped = Object.fromEntries(Object.entries(FROM_ORCA).map(([name, orca]) => [name, `var(--orca-${orca})`]));
  return [rule(':root', { ...mapped, ...DARK }), rule(':root.light', LIGHT), rule(':root[data-gg-accent]', OWN_ACCENT)].join('\n');
}
