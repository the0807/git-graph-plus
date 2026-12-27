// Everything on the page grows with the font size of the editor
// (`editor.fontSize`). VS Code gives a webview 13px for its own text whatever
// the user chose, so the page goes by how far their size is from the default,
// at which it looks as drawn. Only by a part of it (SHARE), as VS Code's own
// menus and lists beside the page don't grow at all. The CSS has its sizes in
// rem, 10px as drawn.

/** The page font size, in pixels, as drawn: 1rem. */
const REM = 10;
/** How much of a change in the editor's font size the page takes on. */
const SHARE = 0.1;

/** VS Code's default `editor.fontSize` on this computer. */
const defaultFontSize = () => (navigator.platform.startsWith('Mac') ? 12 : 14);

function readScale(): number {
  const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--vscode-editor-font-size'));
  if (!(size > 0)) return 1;
  return 1 + (size / defaultFontSize() - 1) * SHARE;
}

let scale = $state(1);

/** A size drawn as `size` pixels, in those of the page. */
export const scaled = (size: number): number => size * scale;

/** Pixels of the page, as drawn: undoes {@link scaled}. */
export const unscaled = (size: number): number => size / scale;

/** The height of a list row, in whole pixels: a list places its rows by it. */
export const scaledRow = (height: number): number => Math.round(height * scale);

/** A size drawn as `size` pixels, for a style. */
export const rem = (size: number): string => `${size / REM}rem`;

/** Follow the editor's font size, also when it changes. Returns how to stop. */
export function followFontSize(): () => void {
  const root = document.documentElement;
  const apply = () => {
    scale = readScale();
    const size = `${REM * scale}px`;
    // Setting it calls the observer again.
    if (root.style.fontSize !== size) root.style.fontSize = size;
  };
  apply();
  const observer = new MutationObserver(apply);
  observer.observe(root, { attributes: true, attributeFilter: ['style'] });
  return () => observer.disconnect();
}
