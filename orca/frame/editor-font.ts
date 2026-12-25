// The diff is shown in the font of the editor, as in VS Code. Orca's theme
// variables have a monospace font, but not the editor's own nor its size.

export interface EditorFont {
  /** With Orca's fallbacks, as CSS takes it. */
  cssFontFamily: string;
  /** In pixels, with the editor's zoom. */
  fontSize: number;
}

/** The slice of Orca's frame API this uses. */
export interface EditorFontSource {
  readonly host: { call(method: 'editor.readTypography'): Promise<EditorFont> };
  on(event: 'editor.typography.changed', handler: (font: EditorFont) => void): unknown;
}

function apply({ cssFontFamily, fontSize }: EditorFont): void {
  const { style } = document.documentElement;
  style.setProperty('--vscode-editor-font-family', cssFontFamily);
  style.setProperty('--vscode-editor-font-size', `${fontSize}px`);
}

/** Never rejects. */
export async function followEditorFont(orca: EditorFontSource): Promise<void> {
  let changed = false;
  orca.on('editor.typography.changed', font => {
    changed = true;
    apply(font);
  });
  try {
    const font = await orca.host.call('editor.readTypography');
    // A change that came meanwhile is newer than the answer.
    if (!changed) apply(font);
  } catch (err) {
    // The theme's monospace font stays. Orca keeps the console's warnings.
    console.warn('Could not read the editor font', err);
  }
}
