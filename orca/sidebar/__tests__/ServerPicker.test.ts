import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ServerProblem, ServerState } from '../../worker/protocol';
import { text } from '../../worker/strings';
import ServerPicker from '../ServerPicker.svelte';

let app: ReturnType<typeof mount> | undefined;
const onChoose = vi.fn<(alias: string | null) => Promise<ServerProblem | null>>(async () => null);
const onRetry = vi.fn();
const onCopy = vi.fn();
const show = (server: ServerState) => {
  app = mount(ServerPicker, { target: document.body, props: { server, language: 'en', onChoose, onRetry, onCopy } });
  flushSync();
};
const button = (key: Parameters<typeof text>[0]) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text(key, 'en'))!;
const settle = async () => { await Promise.resolve(); await Promise.resolve(); flushSync(); };
const PROBLEM: ServerProblem = { message: 'Check the key', detail: 'Host key verification failed.', command: 'ssh web' };

beforeEach(() => { vi.clearAllMocks(); });
afterEach(async () => {
  if (app) await unmount(app);
  document.body.replaceChildren();
});

describe('ServerPicker', () => {
  it('has the suggested server selected, and connects only when told to', async () => {
    show({ kind: 'ssh', aliases: ['web', 'db'], suggested: 'db', chosen: null });
    expect(document.querySelector('select')!.value).toBe('db');
    expect(onChoose).not.toHaveBeenCalled();
    button('connect').click();
    flushSync();
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('db');
    expect(document.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
    await settle();
  });

  it('asks to choose when nothing is suggested', () => {
    show({ kind: 'ssh', aliases: ['web', 'db'], suggested: null, chosen: null });
    expect(button('connect').disabled).toBe(true);
    const select = document.querySelector('select')!;
    select.value = 'web';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(button('connect').disabled).toBe(false);
  });

  it('shows why a choice failed, and lets another be made', async () => {
    onChoose.mockResolvedValueOnce(PROBLEM);
    show({ kind: 'ssh', aliases: ['web', 'db'], suggested: 'web', chosen: null });
    button('connect').click();
    await settle();
    expect(document.body.textContent).toContain('Check the key');
    expect(document.body.textContent).toContain('Host key verification failed.');
    button('copyCommand').click();
    expect(onCopy).toHaveBeenCalledWith('ssh web');
    expect(button('connect').disabled).toBe(false);
  });

  it('offers to try a chosen server again, or another one', () => {
    show({ kind: 'ssh', aliases: ['web'], suggested: null, chosen: 'web', problem: PROBLEM });
    expect(document.querySelector('select')).toBeNull();
    button('tryAgain').click();
    expect(onRetry).toHaveBeenCalled();
    button('chooseOtherServer').click();
    expect(onChoose).toHaveBeenCalledWith(null);
  });

  it('asks for a command for a paired server, and keeps one that failed to be corrected', async () => {
    show({ kind: 'paired', command: 'ssh -T wrong sh', problem: PROBLEM });
    const field = document.querySelector('textarea')!;
    expect(field.value).toBe('ssh -T wrong sh');
    expect(document.body.textContent).toContain('Check the key');
    const type = (value: string) => {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    };
    type('  ');
    expect(button('connect').disabled).toBe(true);
    type(' export A=1\nssh -T right sh\n');
    button('connect').click();
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('export A=1\nssh -T right sh');
    await settle();
  });

  it('says what to do without any server', () => {
    show({ kind: 'ssh', aliases: [], suggested: null, chosen: null });
    expect(document.body.textContent).toContain(text('noSshServers', 'en'));
    expect(document.querySelector('select')).toBeNull();
    button('tryAgain').click();
    expect(onRetry).toHaveBeenCalled();
  });
});
