import type { Theme } from '../worker/protocol';
import { OVERLAY_CSS } from './overlay';
import { themeCss } from './theme';

// What the graph tab and the sidebar panel share as pages in Orca.

export const theme = (): Theme => (document.documentElement.classList.contains('light') ? 'light' : 'dark');

/** The classes VS Code gives the body of a webview. */
export function applyThemeKind(): void {
  const light = theme() === 'light';
  document.body.classList.toggle('vscode-light', light);
  document.body.classList.toggle('vscode-dark', !light);
}

/** Give the page VS Code's colors, from Orca's. */
export function stylePage(language: string): void {
  const style = document.createElement('style');
  style.textContent = themeCss() + OVERLAY_CSS;
  // First, so the app's own rules win over it.
  document.head.prepend(style);
  applyThemeKind();
  document.documentElement.lang = language;
}

export const isVisible = () => document.visibilityState === 'visible';
