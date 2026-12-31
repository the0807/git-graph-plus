import { describe, it, expect, beforeEach } from 'vitest';
import { postFromHost, settle } from './host-reply';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import App from '../App.svelte';
import { tick } from 'svelte';
import { t } from '../lib/i18n/index.svelte';
import { commitStore } from '../lib/stores/commits.svelte';
import { uiStore } from '../lib/stores/ui.svelte';
import { waitUntil } from './wait-until';

// setup.ts resets every store to its defaults; App's tests start with
// auto-loading off so a render doesn't ask for more history by itself.
beforeEach(() => {
  // On by default; App tests that scroll would otherwise load more.
  uiStore.autoLoadHistory = false;
});

describe('App — conflict banner', () => {
  it('resolve button is disabled while any file is unresolved', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'merge',
      files: [{ path: 'a.ts', resolved: false }, { path: 'b.ts', resolved: true }],
    });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    const resolveBtn = container.querySelector<HTMLButtonElement>('.conflict-banner .primary')!;
    expect(resolveBtn.disabled).toBe(true);
  });

  it('resolve button enables and posts continueOperation when all files resolved', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'rebase',
      files: [{ path: 'a.ts', resolved: true }],
    });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    const resolveBtn = container.querySelector<HTMLButtonElement>('.conflict-banner .primary')!;
    expect(resolveBtn.disabled).toBe(false);
    globalThis.__postedMessages = [];
    await fireEvent.click(resolveBtn);
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toContain('continueOperation');
  });

  it('keeps the banner until the extension reports the outcome', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: true }] });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-banner .primary')!);
    const types = () => globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    // No optimistic dismissal or success toast on click.
    expect(types()).toEqual(['continueOperation']);
    expect(container.querySelector('.conflict-banner')).not.toBeNull();
    const btn = container.querySelector<HTMLButtonElement>('.conflict-banner .primary')!;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    // A double click while waiting must not continue twice.
    await fireEvent.click(btn);
    expect(types().filter(x => x === 'continueOperation')).toHaveLength(1);

    postFromHost('operationComplete', { operation: 'continue' });
    await waitFor(() => expect(types()).toContain('showNotification'));
  });

  it('re-enables the banner when continuing fails', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: true }] });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-banner .primary')!);
    globalThis.__postedMessages = [];
    postFromHost('error', { message: 'hook failed', source: 'continueOperation' });
    await waitFor(() => expect(container.querySelector<HTMLButtonElement>('.conflict-banner .primary')!.disabled).toBe(false));
    expect(container.querySelector('.conflict-banner')).not.toBeNull();
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'showNotification')).toBe(false);
  });

  it('keeps the banner after confirming abort until the extension reports the outcome', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitUntil(() => container.querySelector('.conflict-banner'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-banner .danger')!);
    const confirm = await waitFor(() => {
      const btn = document.querySelector<HTMLButtonElement>('.form-actions .danger-btn');
      expect(btn).toBeTruthy();
      return btn!;
    });
    globalThis.__postedMessages = [];
    await fireEvent.click(confirm);
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).toEqual(['abortOperation']);
    expect(container.querySelector('.conflict-banner')).not.toBeNull();
    const abortBtn = container.querySelector<HTMLButtonElement>('.conflict-banner .danger')!;
    expect(abortBtn.disabled).toBe(true);
    expect(abortBtn.getAttribute('aria-busy')).toBe('true');

    postFromHost('error', { message: 'could not abort', source: 'abortOperation' });
    await waitFor(() => expect(container.querySelector<HTMLButtonElement>('.conflict-banner .danger')!.disabled).toBe(false));
  });

  it('clicking a conflict file opens it via openConflictFile', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'merge',
      files: [{ path: 'src/a.ts', resolved: false }],
    });
    await waitUntil(() => container.querySelector('.conflict-file'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.conflict-file')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'openConflictFile'
    );
    expect((req!.data as { payload: { file: string } }).payload.file).toBe('src/a.ts');
  });

  it('clicking the inline check stages the file (resolved hint)', async () => {
    const { container } = render(App);
    postFromHost('conflictData', {
      operation: 'merge',
      files: [{ path: 'a.ts', resolved: false }],
    });
    await waitUntil(() => container.querySelector('.conflict-mark-resolved'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector('.conflict-mark-resolved')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'stageFile'
    );
    expect((req!.data as { payload: { file: string } }).payload.file).toBe('a.ts');
  });

  it('the resolved hint is its own button, not nested in the open-file button', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitUntil(() => container.querySelector('.conflict-mark-resolved'));
    const hint = container.querySelector<HTMLElement>('.conflict-mark-resolved')!;
    expect(hint.tagName).toBe('BUTTON');
    expect(hint.closest('.conflict-file')).toBeNull();
    expect(container.querySelector('.conflict-file button, .conflict-file [role="button"]')).toBeNull();
    globalThis.__postedMessages = [];
    await fireEvent.click(hint);
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toEqual(['stageFile']);
  });

  it('lists what is left first, and folds the list once nothing is', async () => {
    const { container } = render(App);
    const names = () => [...container.querySelectorAll('.conflict-file')].map(el => el.textContent?.trim());
    const toggle = () => container.querySelector<HTMLButtonElement>('.conflict-toggle')!;
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: true }, { path: 'src/b.ts', resolved: false }] });
    await waitUntil(() => container.querySelector('.conflict-file'));
    expect(names()).toEqual(['src/b.ts', 'a.ts']);
    expect(container.querySelectorAll('.conflict-mark-resolved')).toHaveLength(1);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: true }, { path: 'src/b.ts', resolved: true }] });
    await waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('false'));
    expect(container.querySelector('.conflict-banner')!.textContent).toContain(t('conflict.banner.allResolved'));
    expect(container.querySelector('.conflict-banner .primary')!.textContent).toContain('Continue Merge');
    await fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('an operationComplete that ends the conflict clears the banner', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitFor(() => expect(container.querySelector('.conflict-banner')).not.toBeNull());
    postFromHost('operationComplete', { operation: 'abort' });
    await tick();
    expect(container.querySelector('.conflict-banner:not([inert])')).toBeNull();
  });

  it('an unrelated operationComplete (a copied hash) keeps the conflict banner', async () => {
    const { container } = render(App);
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitFor(() => expect(container.querySelector('.conflict-banner')).not.toBeNull());
    postFromHost('operationComplete', { operation: 'copied' });
    await tick();
    // An outroing banner stays in the DOM, marked inert, until its slide ends.
    expect(container.querySelector('.conflict-banner:not([inert])')).not.toBeNull();
  });
});

describe('App — rebase pause banner', () => {
  it('stays busy through an unrelated operationComplete and still reports the continue', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    const btns = () => container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns()[1]); // continue
    postFromHost('operationComplete', { operation: 'copied' });
    await tick();
    expect(btns()[1].disabled).toBe(true);
    globalThis.__postedMessages = [];
    postFromHost('operationComplete', { operation: 'continue' });
    await tick();
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string; payload?: { message?: string } }).type === 'showNotification'
        && (m.data as { payload: { message: string } }).payload.message !== t('copiedToClipboard'),
    )).toBe(true);
  });

  it('continue button posts continueOperation', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    globalThis.__postedMessages = [];
    const btns = container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns[1]); // continue
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'continueOperation'
    )).toBe(true);
  });

  it('abort keeps the pause banner busy until the extension reports the outcome', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    const btns = container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns[0]); // abort
    await fireEvent.click(await waitUntil(() => container.querySelector<HTMLButtonElement>('.form-actions .danger-btn')));
    expect(container.querySelector('.rebase-pause-banner')).not.toBeNull();
    expect(btns[1].disabled).toBe(true);
    expect(btns[0].getAttribute('aria-busy')).toBe('true');
  });

  it('abort asks first, then posts abortOperation', async () => {
    const { container } = render(App);
    postFromHost('operationPaused', { operation: 'rebase' });
    await waitUntil(() => container.querySelector('.rebase-pause-banner'));
    globalThis.__postedMessages = [];
    const btns = container.querySelectorAll<HTMLButtonElement>('.rebase-pause-banner button');
    await fireEvent.click(btns[0]); // abort
    const aborts = () => globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === 'abortOperation').length;
    const confirm = await waitUntil(() => container.querySelector<HTMLButtonElement>('.form-actions .danger-btn'));
    expect(aborts()).toBe(0);
    await fireEvent.click(confirm);
    expect(aborts()).toBe(1);
  });
});

describe('App — error bar', () => {
  it('dismiss button clears uiStore.errorMessage', async () => {
    const { container } = render(App);
    postFromHost('error', { message: 'boom' });
    await waitUntil(() => container.querySelector('.error-bar'));
    expect(container.querySelector('.error-bar')!.getAttribute('role')).toBe('alert');
    expect(uiStore.errorMessage).toBe('boom');
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.error-dismiss')!);
    expect(uiStore.errorMessage).toBeNull();
  });
});

describe('App — a failed log read', () => {
  it('ends Load more, so it can be tried again', async () => {
    render(App);
    commitStore.setLoadingMore(true);
    postFromHost('error', { message: 'git log failed', source: 'getLog' });
    await waitFor(() => expect(commitStore.loadingMore).toBe(false));
  });

  it('is the only error that ends the graph\'s loading', async () => {
    render(App);
    commitStore.setLoading(true);
    postFromHost('error', { message: 'fetch failed', source: 'fetch' });
    await waitFor(() => expect(uiStore.errorMessage).toBe('fetch failed'));
    expect(commitStore.loading).toBe(true);
  });
});

describe('App — visibility-driven conflict refresh', () => {
  it('re-requests conflict status when the webview regains focus during a conflict', async () => {
    render(App);
    // A conflict is in progress.
    postFromHost('conflictData', { operation: 'merge', files: [{ path: 'a.ts', resolved: false }] });
    await waitUntil(() => document.querySelector('.conflict-banner'));
    globalThis.__postedMessages = [];
    // Regaining focus (document not hidden) should trigger a refreshConflicts.
    // Showing the tab gives it the focus too, which asks once.
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(globalThis.__postedMessages.filter(
      (m) => (m.data as { type?: string }).type === 'refreshConflicts'
    )).toHaveLength(1);
  });

  it('does not refresh conflicts on focus when there is no conflict', async () => {
    render(App);
    await waitUntil(() => globalThis.__postedMessages.length > 0);
    globalThis.__postedMessages = [];
    window.dispatchEvent(new Event('focus'));
    // Give any handler a tick to run.
    await settle();
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'refreshConflicts'
    )).toBe(false);
  });
});

it('tells the host which view is open, once it said that it is ready', async () => {
  globalThis.__postedMessages = [];
  render(App);
  const views = ['graph', 'pipelines', 'stats', 'graph'] as const;
  for (const view of views) {
    uiStore.viewMode = view;
    await settle();
  }
  const sent = globalThis.__postedMessages.map(m => m.data as { type: string; payload?: { view: string } });
  expect(sent.filter(m => m.type === 'setView').map(m => m.payload!.view)).toEqual(views);
  expect(sent.findIndex(m => m.type === 'webviewReady')).toBeLessThan(sent.findIndex(m => m.type === 'setView'));
});
