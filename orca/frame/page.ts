import type { Theme } from '../worker/protocol';
import { OVERLAY_CSS } from './overlay';
import { hasHue, themeCss } from './theme';

// What the graph tab and the sidebar panel share as pages in Orca.

export const theme = (): Theme => (document.documentElement.classList.contains('light') ? 'light' : 'dark');

/** Orca's `primary` as red, green and blue. A theme can write it in any of
 *  CSS's color notations; a canvas reads them all. */
function primaryColor(): number[] {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  if (!context) return [0, 0, 0];
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--orca-primary').trim();
  context.fillRect(0, 0, 1, 1);
  return [...context.getImageData(0, 0, 1, 1).data.subarray(0, 3)];
}

/** Follow Orca's theme in what CSS variables can't: the classes VS Code gives
 *  the body of a webview, and whether the theme has an accent color. */
export function applyTheme(): void {
  const light = theme() === 'light';
  document.body.classList.toggle('vscode-light', light);
  document.body.classList.toggle('vscode-dark', !light);
  document.documentElement.toggleAttribute('data-gg-accent', hasHue(primaryColor()));
}

/** Give the page VS Code's colors, from Orca's. */
export function stylePage(language: string): void {
  const style = document.createElement('style');
  style.textContent = themeCss() + OVERLAY_CSS;
  // First, so the app's own rules win over it.
  document.head.prepend(style);
  applyTheme();
  document.documentElement.lang = language;
}

export const isVisible = () => document.visibilityState === 'visible';
