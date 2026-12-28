import type { NotifyLevel } from '../worker/protocol';
import { text } from '../worker/strings';
import { removeAfterAnimation } from '../../webview-ui/src/lib/remove-after-animation';

// What the tab shows itself, outside the webview app. Text is always set as
// textContent: messages can hold branch names and git output. What appears moves
// as in the app (motion.css, which its page has).

const NOTICE_MS = 5_000;
/** Git output can be long: time to read it. */
const NOTICE_MS_PER_CHAR = 50;
const LONGEST_NOTICE_MS = 30_000;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (content !== undefined) el.textContent = content;
  return el;
}

/** Adds to the notices in the corner. */
function stackNotice(notice: HTMLElement): void {
  let stack = document.querySelector('.gg-notices');
  if (!stack) {
    stack = element('div', 'gg-notices');
    stack.setAttribute('role', 'status');
    document.body.append(stack);
  }
  stack.append(notice);
}

/** Fades out what was answered or is over: nobody can use it from now on. */
function takeAway(el: HTMLElement): void {
  el.inert = true;
  el.classList.add('motion-leave');
  removeAfterAnimation(el);
}

/** A short notice in the corner; several stack. */
export function showNotice(level: NotifyLevel, message: string): void {
  const notice = element('div', `gg-notice gg-${level} motion-popup motion-up`, message);
  stackNotice(notice);
  setTimeout(() => takeAway(notice), Math.min(Math.max(NOTICE_MS, message.length * NOTICE_MS_PER_CHAR), LONGEST_NOTICE_MS));
}

export interface Question { level: NotifyLevel; message: string; detail?: string; buttons: string[] }

/** Resolves with what `show` answers, or null once `signal` aborts. `show`
 *  adds its element to the page, and it goes with the answer. */
function answerOf(signal: AbortSignal, show: (answer: (value: string | null) => void) => HTMLElement): Promise<string | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise(resolve => {
    const answer = (value: string | null) => {
      signal.removeEventListener('abort', onAbort);
      takeAway(shown);
      resolve(value);
    };
    const onAbort = () => answer(null);
    const shown = show(answer);
    signal.addEventListener('abort', onAbort);
  });
}

function actionButton(label: string, className: string, onPress: () => void): HTMLButtonElement {
  const button = element('button', `gg-action ${className}`, label);
  button.type = 'button';
  button.addEventListener('click', onPress);
  return button;
}

/** A notice that stays until a button, or its close button (null), is pressed. */
export function askInNotice({ level, message, buttons }: Question, language: string, signal: AbortSignal): Promise<string | null> {
  return answerOf(signal, answer => {
    const notice = element('div', `gg-notice gg-${level} motion-popup motion-up`);
    const close = element('button', 'gg-close codicon codicon-close');
    close.type = 'button';
    close.setAttribute('aria-label', text('close', language));
    close.addEventListener('click', () => answer(null));
    const actions = element('div', 'gg-actions');
    actions.append(...buttons.map(label => actionButton(label, 'gg-primary', () => answer(label))));
    notice.append(close, element('p', '', message), actions);
    stackNotice(notice);
    return notice;
  });
}

/** A dialog over the tab. Cancel (null) has the focus, so Enter does no harm. */
export async function askInDialog({ level, message, detail, buttons }: Question, language: string, signal: AbortSignal): Promise<string | null> {
  const opener = document.activeElement;
  const answered = await answerOf(signal, answer => {
    const backdrop = element('div', 'gg-backdrop motion-overlay');
    const dialog = element('div', `gg-dialog gg-${level} motion-dialog`);
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', message);
    const actions = element('div', 'gg-actions');
    const cancel = actionButton(text('cancel', language), '', () => answer(null));
    const all = [cancel, ...buttons.map(label => actionButton(label, 'gg-primary', () => answer(label)))];
    actions.append(...all);
    dialog.append(element('h2', '', message), ...(detail ? [element('p', '', detail)] : []), actions);
    // Kept from the app: Escape would close its own modal or panel.
    backdrop.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') answer(null);
      if (event.key !== 'Tab') return;
      event.preventDefault();
      const at = all.findIndex(button => button === document.activeElement);
      all[(at + (event.shiftKey ? all.length - 1 : 1)) % all.length].focus();
    });
    backdrop.append(dialog);
    document.body.append(backdrop);
    cancel.focus();
    return backdrop;
  });
  if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
  return answered;
}

/** Covers the tab with a message and one button, which removes it. */
export function showCover(message: string, action: string, onAction: () => void): void {
  document.querySelector('.gg-cover')?.remove();
  const cover = element('div', 'gg-cover motion-content');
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
.gg-notices{position:fixed;right:1.6rem;bottom:1.6rem;z-index:10000;display:flex;flex-direction:column;gap:0.8rem;max-width:min(42rem,calc(100vw - 3.2rem))}
.gg-notice{padding:0.8rem 1.2rem;border:1px solid var(--vscode-editorWidget-border);border-radius:0.8rem;background:var(--vscode-editorWidget-background);color:var(--vscode-foreground);overflow-wrap:anywhere;white-space:pre-line}
.gg-notice.gg-error{border-color:var(--vscode-errorForeground)}
.gg-notice p{margin:0 2.4rem 0 0}
.gg-notice{position:relative}
.gg-close{position:absolute;top:0.6rem;right:0.6rem;padding:0.2rem;border:0;border-radius:0.6rem;background:none;color:inherit;cursor:pointer}
.gg-close:hover{background:var(--vscode-toolbar-hoverBackground)}
.gg-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:0.8rem;margin-top:1rem}
.gg-action{padding:0.4rem 1.2rem;border:0;border-radius:0.6rem;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer}
.gg-action:hover{background:var(--vscode-button-secondaryHoverBackground,var(--vscode-button-secondaryBackground))}
.gg-action.gg-primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
.gg-action.gg-primary:hover,.gg-cover .gg-cover-action:hover{background:var(--vscode-button-hoverBackground)}
.gg-action:focus-visible,.gg-close:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
.gg-backdrop{position:fixed;inset:0;z-index:10002;display:flex;align-items:center;justify-content:center;padding:1.6rem;background:rgba(0,0,0,.45)}
.gg-dialog{box-sizing:border-box;width:min(44rem,100%);max-height:100%;overflow:auto;padding:1.6rem;border:1px solid var(--vscode-editorWidget-border);border-radius:1.2rem;background:var(--vscode-editorWidget-background);color:var(--vscode-foreground)}
.gg-dialog h2{margin:0;font-size:1.5rem;font-weight:600;overflow-wrap:anywhere}
.gg-dialog p{margin:0.8rem 0 0;overflow-wrap:anywhere;white-space:pre-line}
.gg-cover{position:fixed;inset:0;z-index:10001;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.2rem;background:var(--vscode-editor-background);color:var(--vscode-foreground)}
.gg-cover-action{padding:0.6rem 1.4rem;border:0;border-radius:0.6rem;background:var(--vscode-button-background);color:var(--vscode-button-foreground);cursor:pointer}
`;
