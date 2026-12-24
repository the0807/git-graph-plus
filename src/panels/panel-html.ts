import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { readLocaleSetting } from '../utils/config';
import { webviewCsp } from '../utils/webview-csp';
import { fileIconRoots } from './panel-appearance';

/** gitGraphPlus.locale, with 'auto' following VS Code's display language. */
export function resolveLocale(): string {
  const localeSetting = readLocaleSetting();
  return localeSetting === 'auto' ? (vscode.env.language || 'en') : localeSetting;
}

/** The folders the webview may load files from. */
export function baseResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
  return [
    vscode.Uri.joinPath(extensionUri, 'webview-ui', 'dist'),
    vscode.Uri.joinPath(extensionUri, 'node_modules', '@vscode', 'codicons', 'dist'),
    ...fileIconRoots(extensionUri),
  ];
}

/** A CSP script nonce: unguessable, so from a cryptographic source. */
function getNonce(): string {
  return randomBytes(16).toString('base64');
}

/** The page that loads the webview app. */
export function panelHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const distUri = vscode.Uri.joinPath(extensionUri, 'webview-ui', 'dist');
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'main.js'));
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'main.css'));
  const codiconUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'node_modules', '@vscode', 'codicons', 'dist', 'codicon.css')
  );

  const nonce = getNonce();
  // Carry the locale in the html so the webview renders its first frame in
  // the right language instead of flashing English until setLocale arrives.
  const htmlLang = resolveLocale().replace(/[^A-Za-z0-9_-]/g, '') || 'en';

  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${webviewCsp(webview.cspSource, nonce)}">
  <link rel="stylesheet" href="${codiconUri}">
  <link rel="stylesheet" href="${styleUri}">
  <title>Git Graph+</title>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
