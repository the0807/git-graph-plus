// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FrameTask } from '../../worker/protocol';
import { runTask, type TaskHost } from '../tasks';

const refused = () => Promise.reject(new Error('no recent click'));
const openExternal = vi.fn<TaskHost['shell']['openExternal']>();
const saveAs = vi.fn<TaskHost['files']['saveAs']>();
const orca: TaskHost = { shell: { openExternal }, files: { saveAs } };
/** What each execCommand('copy') put on the clipboard; null: refused. */
let copies: Array<string | null>;
let copyWorks: boolean;

beforeEach(() => {
  vi.resetAllMocks();
  document.body.replaceChildren();
  copies = [];
  copyWorks = true;
  document.execCommand = () => {
    if (!copyWorks) { copies.push(null); return false; }
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { setData: (_type: string, value: string) => { copies.push(value); } } });
    document.activeElement!.dispatchEvent(event);
    return true;
  };
});

const run = (task: FrameTask, signal = new AbortController().signal) => runTask(task, orca, 'en', signal);
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];
const button = (label: string) => vi.waitFor(() => {
  const found = buttons().find(b => b.textContent === label);
  if (!found) throw new Error(`no ${label} button`);
  return found;
});

it('says it is there without asking the user', async () => {
  expect(await run({ kind: 'present' })).toBe('done');
  expect(buttons()).toEqual([]);
});

describe('copy, open and save', () => {
  it('copies the exact text and gives the focus back', async () => {
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    expect(await run({ kind: 'copy', text: 'a\r\nb' })).toBe('done');
    expect(copies).toEqual(['a\r\nb']);
    expect(document.activeElement).toBe(field);
    expect(document.querySelectorAll('textarea')).toHaveLength(0);
  });

  it('offers a button when the click was too long ago', async () => {
    copyWorks = false;
    const copying = run({ kind: 'copy', text: 'a' });
    const press = await button('Copy');
    copyWorks = true;
    press.click();
    expect(await copying).toBe('done');
    expect(copies).toEqual([null, 'a']);

    openExternal.mockImplementationOnce(refused).mockResolvedValueOnce({ opened: true });
    const opening = run({ kind: 'openExternal', url: 'https://example.com/' });
    (await button('Open')).click();
    expect(await opening).toBe('done');

    saveAs.mockImplementationOnce(refused).mockResolvedValueOnce({ status: 'saved' });
    const saving = run({ kind: 'saveAs', name: 'a.patch', mimeType: 'text/x-patch', base64: btoa('a\xff') });
    (await button('Save')).click();
    expect(await saving).toBe('done');
    const { data, suggestedName } = saveAs.mock.calls[1][0];
    expect([...new Uint8Array(data)]).toEqual([0x61, 0xff]);
    expect(suggestedName).toBe('a.patch');
  });

  it('takes the user\'s cancel for an answer', async () => {
    openExternal.mockResolvedValueOnce({ opened: false, reason: 'cancelled' });
    expect(await run({ kind: 'openExternal', url: 'https://example.com/' })).toBeNull();
    saveAs.mockResolvedValueOnce({ status: 'cancelled' });
    expect(await run({ kind: 'saveAs', name: 'a', mimeType: '', base64: '' })).toBeNull();
    expect(buttons()).toHaveLength(0);
  });

  it('gives up when it fails from the button too', async () => {
    openExternal.mockImplementation(refused);
    const opening = run({ kind: 'openExternal', url: 'https://example.com/' });
    (await button('Open')).click();
    expect(await opening).toBeNull();
    expect(document.body.textContent).toContain('no recent click');
  });
});

describe('questions', () => {
  const question = (modal: boolean): FrameTask => ({ kind: 'ask', level: 'warning', message: 'Remove <b>origin</b>?', detail: 'It is gone.', modal, buttons: ['Remove', 'Other'] });

  it('waits in the corner for a button, or its close button', async () => {
    const asked = run(question(false));
    expect(document.body.textContent).toContain('<b>origin</b>');
    (await button('Remove')).click();
    expect(await asked).toBe('Remove');
    expect(buttons()).toHaveLength(0);

    const closed = run(question(false));
    document.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
    expect(await closed).toBeNull();
  });

  it('asks a modal one so that neither Enter nor Escape does it', async () => {
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    const asked = run(question(true));
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('It is gone.');
    expect(document.activeElement!.textContent).toBe('Cancel');
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.removeEventListener('keydown', outside);
    expect(await asked).toBeNull();
    // The app would close its own modal or panel on it.
    expect(outside).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it('goes away when nobody waits for the answer any more', async () => {
    const abort = new AbortController();
    const both = [run(question(true), abort.signal), run(question(false), abort.signal)];
    abort.abort();
    expect(await Promise.all(both)).toEqual([null, null]);
    expect(buttons()).toHaveLength(0);
    expect(await run(question(false), abort.signal)).toBeNull();
  });
});
