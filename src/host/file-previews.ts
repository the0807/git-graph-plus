import * as vscode from 'vscode';
import { extensionOf } from '../git/image-types';

/** A way to show some files other than how they open by default. Images, SVG
 *  and PDF are not here: Open File already shows them as pictures. */
interface FilePreview {
  /** File name extensions, in lower case and without the dot. */
  extensions: readonly string[];
  open(uri: vscode.Uri): Promise<void>;
}

const MARKDOWN_EXTENSION = 'vscode.markdown-language-features';
/** Left out by choice, even where an extension has a viewer for it. */
const HTML_EXTENSIONS = ['html', 'htm'];

const openWith = (viewType: string) => async (uri: vscode.Uri) => {
  await vscode.commands.executeCommand('vscode.openWith', uri, viewType);
};

/** The extensions a glob like `*.pdf` or `*.{md,markdown}` names; none for another kind. */
function extensionsOf(pattern: unknown): string[] {
  const match = typeof pattern === 'string' ? /^\*\.(?:\{([^{}*?/]+)\}|([^{}*?/]+))$/.exec(pattern) : null;
  return match ? (match[1] ?? match[2]).split(',').map(ext => ext.trim().toLowerCase()) : [];
}

/** What an extension's package.json may say; written by anyone, so nothing is sure. */
interface CustomEditor {
  viewType?: unknown;
  displayName?: unknown;
  /** One for all, or one per kind of editor. */
  priority?: unknown;
  selector?: unknown;
}

/** The viewers of an extension that files don't open in by default. */
function optionalViewers(extension: vscode.Extension<unknown>): FilePreview[] {
  const { contributes } = (extension.packageJSON ?? {}) as { contributes?: { customEditors?: unknown } };
  const editors: unknown = contributes?.customEditors;
  if (!Array.isArray(editors)) return [];
  return (editors as (CustomEditor | null)[]).flatMap(editor => {
    if (!editor || typeof editor.viewType !== 'string' || !Array.isArray(editor.selector)) return [];
    const priority = (editor.priority as { textEditor?: unknown } | undefined)?.textEditor ?? editor.priority;
    // An optional editor can also be one to edit in, such as a hex editor.
    if (priority !== 'option' || !/preview|viewer/i.test(`${editor.viewType} ${String(editor.displayName)}`)) return [];
    const extensions = (editor.selector as ({ filenamePattern?: unknown } | null)[]).flatMap(s => extensionsOf(s?.filenamePattern))
      .filter(ext => !HTML_EXTENSIONS.includes(ext));
    return [{ extensions, open: openWith(editor.viewType) }];
  });
}

/** The first that takes a file is the one used. Read each time, as extensions come and go. */
function filePreviews(): FilePreview[] {
  const previews: FilePreview[] = [];
  if (vscode.extensions.getExtension(MARKDOWN_EXTENSION)) {
    previews.push({
      extensions: ['md', 'mkd', 'mkdn', 'mdwn', 'mdown', 'markdown', 'markdn'],
      open: async uri => { await vscode.commands.executeCommand('markdown.showPreview', uri); },
    });
  }
  for (const extension of vscode.extensions.all) {
    if (extension.id !== MARKDOWN_EXTENSION) previews.push(...optionalViewers(extension));
  }
  return previews;
}

/** The file name extensions `openPreview` has a preview for. */
export function previewableExtensions(): string[] {
  return [...new Set(filePreviews().flatMap(p => p.extensions))];
}

export async function openPreview(uri: vscode.Uri): Promise<void> {
  const preview = filePreviews().find(p => p.extensions.includes(extensionOf(uri.path)));
  if (preview) await preview.open(uri);
  // Its viewer was removed after the menu was shown.
  else await vscode.commands.executeCommand('vscode.open', uri, { preview: false });
}
