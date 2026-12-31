import * as vscode from 'vscode';
import * as path from 'path';
import { readFile } from 'fs/promises';
import { fileIconThemeRoots, loadFileIconTheme } from '../services/file-icon-theme';
import { samePath } from '../utils/path';
import { buildLanguageMaps } from '../utils/icon-theme';
import type { ColorThemeKind, FileIconTheme } from '../utils/theme-types';
import { findShownTheme, loadColorTheme } from '../utils/color-theme';
import { collectGrammars, loadGrammarBundle, type GrammarContribution } from '../utils/grammars';
import { SequenceGuard } from '../utils/sequence-guard';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';

/** The active color theme's kind, as the webview names it. */
export function colorThemeKind(): ColorThemeKind {
  switch (vscode.window.activeColorTheme?.kind) {
    case 1: return 'light';
    case 3: return 'highContrast';
    case 4: return 'highContrastLight';
    default: return 'dark';
  }
}

function iconThemeSource(extensionUri: vscode.Uri) {
  return {
    iconThemeId: vscode.workspace.getConfiguration('workbench').get<string | null>('iconTheme'),
    extensions: vscode.extensions?.all ?? [],
    bundledRoot: path.join(extensionUri.fsPath, 'node_modules', 'material-icon-theme'),
  };
}

/** The folders the current file icon theme may load icons from, for the
 *  panel's localResourceRoots. */
export function fileIconRoots(extensionUri: vscode.Uri): vscode.Uri[] {
  return fileIconThemeRoots(iconThemeSource(extensionUri)).map(root => vscode.Uri.file(root));
}

export interface AppearanceHost {
  post(msg: ExtensionMessage): void;
  readonly webview: vscode.Webview;
  readonly extensionUri: vscode.Uri;
  /** The panel's resource roots, the current file icon theme's folders included. */
  baseResourceRoots(): vscode.Uri[];
}

/**
 * What the webview takes from the editor's look (issue #60): tree indent and
 * guides, the file icon theme, the syntax theme and language maps, and
 * TextMate grammars on request.
 */
export class PanelAppearance {
  private fileIconTheme: FileIconTheme | null = null;
  private grammars: GrammarContribution[] | null = null;
  /** Syntax theme loads: a theme switched back and forth starts overlapping loads. */
  private readonly syntaxThemeSequence = new SequenceGuard();
  /** Icon theme loads overlap the same way when the theme is switched quickly. */
  private readonly fileIconThemeSequence = new SequenceGuard();

  /** The syntax theme the webview has. */
  private postedSyntaxTheme: string | null = null;

  constructor(private readonly host: AppearanceHost) {}

  /** The webview starts afresh. */
  onWebviewReady(): void {
    this.postedSyntaxTheme = null;
  }

  postTreeSettings(): void {
    const cfg = vscode.workspace.getConfiguration('workbench.tree');
    const indent = cfg.get<number>('indent', 8);
    const guides = cfg.get<string>('renderIndentGuides', 'onHover');
    this.host.post({
      type: 'setTreeSettings',
      payload: {
        // VS Code clamps the setting to 4..40.
        indent: Math.min(40, Math.max(4, Number.isFinite(indent) ? indent : 8)),
        renderIndentGuides: guides === 'none' || guides === 'always' ? guides : 'onHover',
      },
    });
  }

  /**
   * Load the file icon theme for the details file list: the user's
   * image-based theme, else the bundled Material Icon Theme. The webview may
   * load its SVGs from the folders {@link fileIconRoots} gives.
   */
  async postFileIconTheme(): Promise<void> {
    // Only the newest load applies: an older, slower one finishing last
    // would put back the old theme's resource root and icons.
    const ticket = this.fileIconThemeSequence.issue();
    const { webview, extensionUri } = this.host;
    const source = iconThemeSource(extensionUri);
    const loaded = await loadFileIconTheme({
      ...source,
      bundledManifest: path.join(source.bundledRoot, 'dist', 'material-icons.json'),
      readFile: p => readFile(p, 'utf8'),
      toUri: p => webview.asWebviewUri(vscode.Uri.file(p)).toString(),
    });
    if (!this.fileIconThemeSequence.isCurrent(ticket)) return;
    // Assigning the options reloads the webview, dropping any reply on its
    // way (a first log then never arrived): the panel allows the theme's
    // folder from the start, so only a theme picked since lands here.
    const allowed = webview.options.localResourceRoots ?? [];
    if (loaded && !allowed.some(root => samePath(root.fsPath, loaded.resourceRoot))) {
      webview.options = { ...webview.options, localResourceRoots: this.host.baseResourceRoots() };
    }
    this.fileIconTheme = loaded?.theme ?? null;
    this.postFileIconKind();
  }

  /** Resend the loaded icon theme with the current theme kind: light and
   *  high-contrast themes pick different icon variants. */
  postFileIconKind(): void {
    this.host.post({ type: 'setFileIconTheme', payload: { theme: this.fileIconTheme, kind: colorThemeKind() } });
  }

  /**
   * Send the user's color theme and language maps so the diff view highlights
   * code like the editor does. A null theme means "use Dark+/Light+".
   */
  async postSyntaxTheme(): Promise<void> {
    // Theme switches back and forth can overlap: only the newest load posts,
    // or a slow earlier load would leave the other theme's token colours.
    const ticket = this.syntaxThemeSequence.issue();
    const extensions = vscode.extensions?.all ?? [];
    // None found: the webview uses Dark+ / Light+ for the shown kind.
    const located = findShownTheme(key => vscode.workspace.getConfiguration().get(key), colorThemeKind(), extensions);
    const theme = located ? await loadColorTheme(located.manifest, located.type, p => readFile(p, 'utf8')) : null;
    if (!this.syntaxThemeSequence.isCurrent(ticket)) return;
    const languages = buildLanguageMaps(
      extensions.flatMap(e => (e.packageJSON as { contributes?: { languages?: [] } })?.contributes?.languages ?? []),
    );
    // The setting and the theme both tell of one switch, and each time the
    // webview gets it, it colours an open diff again.
    const loaded = JSON.stringify({ theme, languages });
    if (loaded === this.postedSyntaxTheme) return;
    this.postedSyntaxTheme = loaded;
    this.host.post({ type: 'setSyntaxTheme', payload: { theme, languages } });
  }

  async postGrammar(requestId: string, languageId: string): Promise<void> {
    this.grammars ??= collectGrammars(vscode.extensions?.all ?? []);
    // A grammar that fails to load leaves the file as plain text: answer
    // null so the webview stops waiting, and log why.
    const registrations = await loadGrammarBundle(languageId, this.grammars, p => readFile(p, 'utf8')).catch((err: unknown) => {
      logWarning(`grammar load failed for ${languageId}`, err);
      return null;
    });
    this.host.post({ type: 'grammarData', payload: { requestId, languageId, registrations } });
  }
}
