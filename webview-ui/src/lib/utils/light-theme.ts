/** Whether VS Code's color theme is a light one. A high-contrast light theme has
 *  a class of its own, not `vscode-light`. */
export function isLightTheme(): boolean {
  const classes = typeof document === 'undefined' ? null : document.body.classList;
  return !!classes && (classes.contains('vscode-light') || classes.contains('vscode-high-contrast-light'));
}
