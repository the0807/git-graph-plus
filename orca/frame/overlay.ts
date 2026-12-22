import type { NotifyLevel } from '../worker/protocol';

// What the tab shows itself, outside the webview app. Text is always set as
// textContent: messages can hold branch names and git output.

const NOTICE_MS = 5_000;

function element(tag: string, className: string, content?: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (content !== undefined) el.textContent = content;
  return el;
}

/** A short notice in the corner; several stack. */
export function showNotice(level: NotifyLevel, message: string): void {
  let stack = document.querySelector('.gg-notices');
  if (!stack) {
    stack = element('div', 'gg-notices');
    stack.setAttribute('role', 'status');
    document.body.append(stack);
  }
  const notice = element('div', `gg-notice gg-${level}`, message);
  stack.append(notice);
  setTimeout(() => notice.remove(), NOTICE_MS);
}

export function hideCover(): void {
  document.querySelector('.gg-cover')?.remove();
}

/** Covers the tab with a message and one button, which removes it. */
export function showCover(message: string, action: string, onAction: () => void): void {
  hideCover();
  const cover = element('div', 'gg-cover');
  const button = element('button', 'gg-cover-action', action);
  button.addEventListener('click', () => {
    cover.remove();
    onAction();
  });
  cover.append(element('p', '', message), button);
  document.body.append(cover);
  button.focus();
}

export const OVERLAY_CSS = `
.gg-notices{position:fixed;right:16px;bottom:16px;z-index:10000;display:flex;flex-direction:column;gap:8px;max-width:min(420px,calc(100vw - 32px))}
.gg-notice{padding:8px 12px;border:1px solid var(--vscode-editorWidget-border);border-radius:6px;background:var(--vscode-editorWidget-background);color:var(--vscode-foreground);overflow-wrap:anywhere;white-space:pre-line}
.gg-notice.gg-error{border-color:var(--vscode-errorForeground)}
.gg-cover{position:fixed;inset:0;z-index:10001;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:var(--vscode-editor-background);color:var(--vscode-foreground)}
.gg-cover-action{padding:6px 14px;border:0;border-radius:4px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);cursor:pointer}
`;
