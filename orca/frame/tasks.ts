import type { FrameTask } from '../worker/protocol';
import { text } from '../worker/strings';
import { askInDialog, askInNotice, showNotice } from './overlay';

// What the worker can't do itself: ask the user, and what Orca and the browser
// allow only right after a click or key press in the frame.

/** The slice of Orca's frame API tasks use. */
export interface TaskHost {
  readonly shell: { openExternal(url: string): Promise<{ opened: boolean; reason?: string }> };
  readonly files: { saveAs(options: { suggestedName: string; mimeType: string; data: ArrayBuffer }): Promise<{ status: string }> };
}

const DONE = 'done';

/** Throws when the browser refuses: the last click was too long ago. */
function copyText(value: string): void {
  const focused = document.activeElement;
  // Chrome copies only with something selected; the listener keeps the text
  // exact, as a text area changes line endings.
  const area = document.createElement('textarea');
  area.value = 'x';
  area.style.cssText = 'position:fixed;opacity:0';
  const onCopy = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', value);
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  document.body.append(area);
  document.addEventListener('copy', onCopy, true);
  try {
    area.select();
    if (!document.execCommand('copy')) throw new Error('The browser refused to copy');
  } finally {
    document.removeEventListener('copy', onCopy, true);
    area.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

function bytesOf(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** `attempt` now, and if it fails again from a button the user presses. */
async function withClick(message: string, button: string, language: string, signal: AbortSignal, attempt: () => Promise<string | null>): Promise<string | null> {
  try {
    return await attempt();
  } catch {
    if (await askInNotice({ level: 'info', message, buttons: [button] }, language, signal) === null) return null;
  }
  try {
    return await attempt();
  } catch (err) {
    showNotice('error', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Never rejects. Null when the user cancels, or `signal` says nobody waits
 *  for the answer any more. */
export async function runTask(task: FrameTask, orca: TaskHost, language: string, signal: AbortSignal): Promise<string | null> {
  switch (task.kind) {
    case 'present':
      return DONE;
    case 'ask':
      return (task.modal ? askInDialog : askInNotice)(task, language, signal);
    case 'copy':
      return withClick(text('readyToCopy', language), text('copy', language), language, signal, async () => {
        copyText(task.text);
        return DONE;
      });
    case 'openExternal':
      return withClick(task.url, text('open', language), language, signal, async () => {
        const { opened, reason } = await orca.shell.openExternal(task.url);
        // Orca's window was hidden, so it could not ask.
        if (reason === 'consent-unavailable') throw new Error(reason);
        return opened ? DONE : null;
      });
    case 'saveAs': {
      const data = bytesOf(task.base64);
      return withClick(text('readyToSave', language, task.name), text('save', language), language, signal, async () => {
        const { status } = await orca.files.saveAs({ suggestedName: task.name, mimeType: task.mimeType, data });
        return status === 'saved' ? DONE : null;
      });
    }
  }
}
