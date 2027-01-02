import { tick } from 'svelte';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import { dateFormatStore } from '../../../lib/stores/date-format.svelte';
import CommitDetails from '../CommitDetails.svelte';
import { HOVER_DELAY_MS } from '../../../lib/hover-delay';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { avatarStore } from '../../../lib/stores/avatars.svelte';
import { waitUntil } from '../../../__tests__/wait-until';
import { applyStoreMessage } from '../../../lib/store-messages';
import { postFromHost } from '../../../__tests__/host-reply';
import { commit, deliverCommitDiff, deliverSignature, openCommitTab, openChangesTab, realDblClick } from './CommitDetails.helpers';

describe('CommitDetails — request flow', () => {
  it('asks for the diff, the LFS files and the signature of the commit', async () => {
    render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await waitFor(() => {
      const posted = globalThis.__postedMessages.map(m => m.data as { type?: string; payload?: { hash?: string } });
      expect(posted.map(m => m.type)).toContain('getLfsFiles');
      for (const type of ['getCommitDiff', 'getCommitSignature']) {
        expect(posted.find(m => m.type === type)?.payload?.hash, type).toBe('h1');
      }
    });
  });
});

describe('CommitDetails — signature', () => {
  it('shows the verified signer (enriched with the committer name) and key ID', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.person-name'));
    deliverSignature('h1', { status: 'good', signer: 'Alice', keyId: 'ABCD1234' });
    await waitFor(() => expect(container.querySelector('.sig-detail')).toBeTruthy());
    const text = container.querySelector('.sig-detail')?.textContent ?? '';
    expect(text).toContain('Alice <a@x.com>');
    expect(text).toContain('GPG Key ID: ABCD1234');
    // The status glyph stands by the signer, not by the author, who may be someone else.
    expect(container.querySelectorAll('.sig-icon')).toHaveLength(1);
    expect(container.querySelector('.sig-value > .sig-icon-good')).toBeTruthy();
  });

  it.each([['unverified', 'Unverified'], ['bad', 'Invalid signature']] as const)('says in words that a signature is %s, also when git names neither a signer nor a key', async (status, words) => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.person-name'));
    deliverSignature('h1', { status });
    await waitFor(() => expect(container.querySelector(`.sig-value > .sig-icon-${status}`)).toBeTruthy());
    expect(container.querySelector('.sig-value')?.textContent?.trim()).toBe(words);
    expect(container.querySelector('.sig-detail')).toBeFalsy();
  });

  it('labels an SSH key fingerprint as "SSH Key" instead of "GPG Key ID"', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.person-name'));
    deliverSignature('h1', { status: 'good', signer: 'a@x.com', keyId: 'SHA256:AbCdEf' });
    await waitFor(() => expect(container.querySelector('.sig-detail')).toBeTruthy());
    const text = container.querySelector('.sig-detail')?.textContent ?? '';
    expect(text).toContain('SSH Key: SHA256:AbCdEf');
    expect(text).not.toContain('GPG Key ID');
  });

  it('does not fabricate a signer from the committer for an unverified signature', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.person-name'));
    // git returns no %GS for an untrusted key — must not claim "Signed by <committer>".
    deliverSignature('h1', { status: 'unverified', keyId: 'SHA256:UnTrust' });
    await waitFor(() => expect(container.querySelector('.sig-detail')).toBeTruthy());
    const text = container.querySelector('.sig-detail')?.textContent ?? '';
    expect(text).not.toContain('Signed by');
    expect(text).toContain('SSH Key: SHA256:UnTrust');
    expect(container.querySelector('.sig-icon.sig-icon-unverified')).toBeTruthy();
  });

  it('shows no signature row or glyph for an unsigned commit', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.person-name'));
    deliverSignature('h1', { status: 'none' });
    await Promise.resolve();
    expect(container.querySelector('.sig-detail')).toBeFalsy();
    expect(container.querySelector('.sig-icon')).toBeFalsy();
  });

  it('ignores a stale signature response for a different commit', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.person-name'));
    deliverSignature('other-hash', { status: 'good', signer: 'Mallory' });
    await Promise.resolve();
    expect(container.querySelector('.sig-detail')).toBeFalsy();
    expect(container.querySelector('.sig-icon')).toBeFalsy();
  });
});

describe('CommitDetails — commit info rendering', () => {
  it('renders author name, email, and short hash', async () => {
    const { container } = render(CommitDetails, { commit: commit() });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.person-name'));
    const text = container.textContent ?? '';
    expect(text).toContain('Alice');
    expect(text).toContain('a@x.com');
    expect(text).toContain('abcdef1'); // short hash
  });

  it('shows the relative time after the full date', async () => {
    const date = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
    const { container } = render(CommitDetails, { commit: commit({ author: { name: 'Alice', email: 'a@x.com', date } }) });
    await openCommitTab(container);
    expect(container.querySelector('.person-date')?.textContent).toMatch(/^3d ago · /);
  });

  it('shows the author and the committer, each with their own date, also when they are the same person', async () => {
    const author = { name: 'Alice', email: 'alice@example.com', date: '2024-01-15T10:00:00Z' };
    const committer = { ...author, date: '2024-02-20T10:00:00Z' };
    const { container } = render(CommitDetails, { commit: commit({ author, committer }) });
    await openCommitTab(container);
    const texts = (selector: string) => Array.from(container.querySelectorAll(selector)).map(el => el.textContent?.trim());
    expect(texts('.info-label').slice(0, 2)).toEqual(['Author', 'Committer']);
    expect(texts('.person-date')).toEqual([author, committer].map(({ date }) => dateFormatStore.relativeAndLong(date)));
  });
});

describe('CommitDetails — message view', () => {
  const markdownCommit = () => commit({ subject: 'docs: notes', body: '- one\n- two\n\n**bold** text' });
  const toggle = (container: HTMLElement, label: RegExp) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>('.message-view-toggle button')).find(b => label.test(b.textContent ?? ''))!;

  it('renders Markdown by default, and plain text or Markdown again on request', async () => {
    const { container } = render(CommitDetails, { commit: markdownCommit() });
    await openCommitTab(container);
    expect(container.querySelector('.message-markdown strong')?.textContent).toBe('bold');
    await fireEvent.click(toggle(container, /plain/i));
    expect(container.querySelector('.message-markdown')).toBeNull();
    expect(container.querySelector('.message-subject')?.textContent).toBe('docs: notes');
    expect(container.querySelector('.message-section')?.textContent).toContain('**bold**');
    await fireEvent.click(toggle(container, /markdown/i));
    expect(container.querySelector('.message-markdown')).not.toBeNull();
  });

  it('keeps the plain choice across a tab switch, but not for another commit', async () => {
    const { container, rerender } = render(CommitDetails, { commit: markdownCommit() });
    const commitTab = await openCommitTab(container);
    await fireEvent.click(toggle(container, /plain/i));
    await openChangesTab(container);
    await fireEvent.click(commitTab);
    expect(container.querySelector('.message-markdown')).toBeNull();
    await rerender({ commit: { ...markdownCommit(), hash: 'other' } });
    await openCommitTab(container);
    expect(container.querySelector('.message-markdown')).not.toBeNull();
  });
});

describe('CommitDetails — tabs', () => {
  afterEach(() => { uiStore.commitDetailsDefaultTab = 'commit'; });

  const activeTabText = (container: HTMLElement) =>
    (container.querySelector('.top-tab.active')?.textContent ?? '').toLowerCase();

  it('opens on the Changes tab when commitDetails.defaultTab is "changes" (#72)', () => {
    uiStore.commitDetailsDefaultTab = 'changes';
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    expect(activeTabText(container)).toContain('changes');
  });

  it('keeps the tab in view when another commit is selected', async () => {
    const { container, rerender } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openChangesTab(container);
    expect(activeTabText(container)).toContain('changes');
    await rerender({ commit: commit({ hash: 'h2' }) });
    expect(activeTabText(container)).toContain('changes');
    await openCommitTab(container);
    uiStore.commitDetailsDefaultTab = 'changes';
    await rerender({ commit: commit({ hash: 'h3' }) });
    expect(activeTabText(container)).toContain('commit');
  });

  it('opens a stash selected in the graph on the Changes tab', async () => {
    const { container, rerender } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    expect(activeTabText(container)).toContain('commit');
    await rerender({ commit: commit({ hash: 's1', refs: [{ name: 'stash@{0}', type: 'stash' }] as never }) });
    expect(activeTabText(container)).toContain('changes');
  });

  it('a tab request wins over the default when selecting a commit', async () => {
    const { container, rerender } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    uiStore.detailsTabRequest = { hash: 'h2', tab: 'changes' };
    await Promise.resolve();
    // Not applied to the commit on screen; it waits for its own commit.
    expect(activeTabText(container)).toContain('commit');
    await rerender({ commit: commit({ hash: 'h2' }) });
    expect(activeTabText(container)).toContain('changes');
    expect(uiStore.detailsTabRequest).toBeNull();
  });
});

describe('CommitDetails — header actions', () => {
  it('fullscreen button toggles uiStore.commitDetailFullscreen', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.tab-action-btn')!);
    expect(uiStore.commitDetailFullscreen).toBe(true);
  });

  it('close button clears the selected commit and hides the panel', async () => {
    uiStore.selectedCommitHash = 'h1';
    uiStore.showBottomPanel = true;
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    const btns = container.querySelectorAll<HTMLButtonElement>('.tab-action-btn');
    await fireEvent.click(btns[btns.length - 1]);
    expect(uiStore.selectedCommitHash).toBeNull();
    expect(uiStore.showBottomPanel).toBe(false);
  });
});

describe('CommitDetails — empty / compare', () => {
  it('clears the previous comparison files when the compare target changes', async () => {
    uiStore.comparing = true;
    uiStore.compareRef1 = 'aaaa';
    uiStore.compareRef2 = 'bbbb';
    const { queryByText, findByText } = render(CommitDetails); // compare mode: no commit prop
    // First comparison data arrives
    postFromHost('commitDiffData', { hash: '', files: [{ path: 'old.txt', status: 'M' }] });
    expect(await findByText('old.txt')).toBeTruthy();
    // User switches compare target → refs change → files must clear immediately
    uiStore.compareRef1 = 'cccc';
    uiStore.compareRef2 = 'dddd';
    await waitFor(() => {
      expect(queryByText('old.txt')).toBeNull();
    });
  });

  // The image diff used to read the index and the working tree in every
  // comparison, whatever refs were compared.
  it.each([
    { ref2: 'bbbb' as string | null, after: 'bbbb' },
    { ref2: null, after: 'working' },
  ])('reads a compared image from the compared refs (ref2 $ref2)', async ({ ref2, after }) => {
    uiStore.comparing = true;
    uiStore.compareRef1 = 'aaaa';
    uiStore.compareRef2 = ref2;
    const { container } = render(CommitDetails);
    deliverCommitDiff('', [{ path: 'new.png', status: 'R', oldPath: 'old.png' }]);
    await waitUntil(() => container.querySelector('.file-item'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.file-item')!, { detail: 1 });
    globalThis.__postedMessages = [];
    postFromHost('fileDiffData', { hash: '', file: 'new.png', diff: { file: 'new.png', oldFile: 'old.png', hunks: [], isBinary: true, isImage: true }, compare: { ref1: 'aaaa', ref2 } });
    await waitFor(() => {
      const requests = globalThis.__postedMessages
        .map(m => m.data as { type?: string; payload?: unknown })
        .filter(d => d.type === 'getImageAtRef')
        .map(d => d.payload);
      expect(requests).toEqual([{ ref: 'aaaa', path: 'old.png' }, { ref: after, path: 'new.png' }]);
    });
  });
});

describe('CommitDetails — SHA copy buttons', () => {
  it('copy the full and the short hash', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'abcdef1234567890', abbreviatedHash: 'abcdef1' }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.copy-btns'));
    const [full, short] = container.querySelectorAll<HTMLButtonElement>('.copy-btn');
    globalThis.__postedMessages = [];
    await fireEvent.click(full);
    await fireEvent.click(short);
    expect(globalThis.__postedMessages.map(m => m.data)).toMatchObject([
      { type: 'copyToClipboard', payload: { text: 'abcdef1234567890' } },
      { type: 'copyToClipboard', payload: { text: 'abcdef1' } },
    ]);
  });
});

describe('CommitDetails — parent links', () => {
  it('clicking a loaded parent selects it and scrolls the graph to it', async () => {
    commitStore.setData({ commits: [commit({ hash: 'parentHash1' })] });
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parentHash1', 'parentHash2'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    const before = uiStore.revealRequest?.nonce ?? 0;
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.parent-link')!);
    expect(uiStore.selectedCommitHash).toBe('parentHash1');
    expect(uiStore.revealRequest).toEqual({ hash: 'parentHash1', nonce: before + 1 });
    // The commit the jump came from stays marked in the graph.
    expect(uiStore.jumpOrigin).toBe('abcdef1234567890');
    commitStore.setData({ commits: [] });
  });

  it('clicking a parent outside the loaded window asks for it to be revealed', async () => {
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parentHash1', 'parentHash2'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.parent-link')[1]);
    expect(container.querySelectorAll('.parent-link')).toHaveLength(2);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'revealCommitInGraph', payload: { hash: 'parentHash2' } });
  });

  it('clicking a parent hidden by Simplify or a fold unhides it before selecting (#95)', async () => {
    commitStore.setData({ commits: [], hiddenHashes: ['parentHash1'] });
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parentHash1'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    uiStore.selectedCommitHash = null;
    globalThis.__postedMessages = [];
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.parent-link')!);
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).toEqual(['revealHidden']);
    expect(uiStore.selectedCommitHash).toBeNull();
    commitStore.setData({ commits: [commit({ hash: 'parentHash1' })] });
    expect(uiStore.selectedCommitHash).toBe('parentHash1');
    commitStore.setData({ commits: [] });
  });

  it('omits the PARENTS row when commit has no parents', async () => {
    const { container } = render(CommitDetails, { commit: commit({ parents: [] }) });
    await openCommitTab(container);
    const labels = Array.from(container.querySelectorAll('.meta-label')).map(el => el.textContent?.trim());
    expect(labels).not.toContain('Parents');
  });
});

describe('CommitDetails — refs rendering', () => {
  // The labels are upper-cased by CSS only; compare their text case-blind.
  const metaLabels = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('.meta-label')).map(el => el.textContent?.trim().toLowerCase());

  it('renders REFS row with branch and tag badges', async () => {
    const { container } = render(CommitDetails, {
      commit: commit({
        refs: [
          { type: 'branch', name: 'main' },
          { type: 'tag', name: 'v1.0' },
        ],
      }),
    });
    await openCommitTab(container);
    expect(metaLabels(container)).toContain('refs');
    const text = container.querySelector('.meta-value')?.textContent ?? '';
    expect(text).toMatch(/main/);
    expect(text).toMatch(/v1\.0/);
  });

  it('fills the badge of the current branch and shows the icon of each kind', async () => {
    const { container } = render(CommitDetails, {
      commit: commit({
        refs: [
          { type: 'head', name: 'main' },
          { type: 'branch', name: 'feature' },
          { type: 'tag', name: 'v1.0' },
        ],
      }),
    });
    await openCommitTab(container);
    const badges = Array.from(container.querySelectorAll('.ref-badge'));
    const byText = (txt: string) => badges.find(b => (b.textContent ?? '').includes(txt))!;
    expect(byText('main').classList.contains('badge-head')).toBe(true);
    expect(byText('feature').classList.contains('badge-head')).toBe(false);
    expect(byText('v1.0').classList.contains('badge-head')).toBe(false);
    expect(['main', 'feature', 'v1.0'].map(name => byText(name).querySelector('.badge-mark .codicon')!.classList[1]))
      .toEqual(['codicon-check', 'codicon-git-branch', 'codicon-tag']);
  });

  it('has the pull request of a branch on its badge, which opens it', async () => {
    const at = { remote: 'origin', branch: 'feature' };
    applyStoreMessage({ type: 'pullRequestsData', payload: { searches: true, open: [] } });
    const { container } = render(CommitDetails, { commit: commit({ refs: [{ type: 'remote-branch', remote: 'origin', name: 'feature' }] }) });
    await openCommitTab(container);
    expect(container.querySelector('.badge-request')).toBeNull();
    await vi.waitFor(() => expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'getBranchRequests', payload: { branches: [at] } }));
    applyStoreMessage({ type: 'branchRequests', payload: { branches: [at], requests: [{ ...at, number: '#12', title: 'Pay', url: 'https://x/12', state: 'merged', notes: [], hash: 'abcdef1234567890' }] } });
    await tick();
    await fireEvent.click(container.querySelector('.ref-badge .badge-request.merged')!);
    expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'openExternalUrl', payload: { url: 'https://x/12' } });
  });

  it('hides REFS row when only stash or remote HEAD refs exist', async () => {
    const { container } = render(CommitDetails, {
      commit: commit({
        refs: [
          { type: 'stash', name: 'stash@{0}' },
          { type: 'remote-branch', name: 'HEAD', remote: 'origin' },
        ],
      }),
    });
    await openCommitTab(container);
    expect(metaLabels(container)).not.toContain('refs');
  });
});

describe('CommitDetails — combined layout (#135)', () => {
  beforeEach(() => { uiStore.commitDetailsLayout = 'combined'; });
  afterEach(() => { uiStore.commitDetailsLayout = 'tabs'; });

  const openDiffs = () => globalThis.__postedMessages
    .filter((m) => (m.data as { type?: string }).type === 'openDiff')
    .map((m) => (m.data as { payload: { file: string; oldPath?: string; target: object } }).payload);

  it('shows the details and the files together, without tabs', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }, { path: 'b.ts', status: 'A' }]);
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(2));
    expect(container.querySelector('.top-tab')).toBeNull();
    expect(container.querySelector('.message-subject')?.textContent).toContain('fix: thing');
    expect(container.querySelector('.files-header .tab-count')?.textContent).toBe('2');
  });

  it('opens a clicked file in the editor and fetches no inline diff', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'new.ts', status: 'R', oldPath: 'old.ts' }]);
    await waitUntil(() => container.querySelector('.file-item'));
    globalThis.__postedMessages = [];
    const fileBtn = container.querySelector<HTMLButtonElement>('.file-item')!;
    await fireEvent.click(fileBtn, { detail: 1 });
    expect(fileBtn.classList.contains('selected')).toBe(true);
    expect(openDiffs()).toEqual([{ file: 'new.ts', oldPath: 'old.ts', target: { hash: 'h1' } }]);
    expect(globalThis.__postedMessages.some((m) => (m.data as { type?: string }).type === 'getFileDiff')).toBe(false);
    expect(container.querySelector('.diff-toolbar')).toBeNull();
  });

  it('opens the editor once on a double-click and keeps the file selected', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await waitUntil(() => container.querySelector('.file-item'));
    globalThis.__postedMessages = [];
    const fileBtn = container.querySelector<HTMLButtonElement>('.file-item')!;
    vi.useFakeTimers();
    await realDblClick(fileBtn);
    // Past the collapse delay a first click starts.
    vi.advanceTimersByTime(300);
    expect(openDiffs()).toHaveLength(1);
    expect(fileBtn.classList.contains('selected')).toBe(true);
  });

  it('arrow keys move the selection without opening the editor', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }, { path: 'b.ts', status: 'M' }]);
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(2));
    const [first, second] = Array.from(container.querySelectorAll<HTMLButtonElement>('.file-item'));
    await fireEvent.click(first, { detail: 1 });
    globalThis.__postedMessages = [];
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(second.classList.contains('selected')).toBe(true);
    expect(openDiffs()).toEqual([]);
  });
});

describe('CommitDetails — parent hover preview', () => {
  it('mouseenter on a parent posts getCommitData when not cached', async () => {
    vi.useFakeTimers();
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parent1'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    globalThis.__postedMessages = [];
    await fireEvent.mouseEnter(container.querySelector('.parent-link')!, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'getCommitData'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { hash: string } }).payload.hash).toBe('parent1');
    vi.useRealTimers();
  });

  it('uses cached commit when commitStore already has it (no postMessage)', async () => {
    vi.useFakeTimers();
    commitStore.commits = [commit({ hash: 'parent1', subject: 'parent commit' })];
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parent1'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    globalThis.__postedMessages = [];
    await fireEvent.mouseEnter(container.querySelector('.parent-link')!, { clientX: 50, clientY: 50 });
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    // No getCommitData request when commit is in the store cache
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'getCommitData'
    )).toBe(false);
    vi.useRealTimers();
  });

  it('mouseleave before delay cancels the preview', async () => {
    vi.useFakeTimers();
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parent1'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    const link = container.querySelector('.parent-link')!;
    globalThis.__postedMessages = [];
    await fireEvent.mouseEnter(link, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(200);
    await fireEvent.mouseLeave(link);
    vi.advanceTimersByTime(500);
    // Delay cancelled; nothing posted
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'getCommitData'
    )).toBe(false);
    vi.useRealTimers();
  });
});

describe('CommitDetails — hover preview cache & navigate', () => {
  it('commitData message stores the commit in the preview cache and shows preview if hovering', async () => {
    vi.useFakeTimers();
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parent1'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    // Hover to set hoveredHash + previewPos
    await fireEvent.mouseEnter(container.querySelector('.parent-link')!, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(HOVER_DELAY_MS); // triggers getCommitData (no cache)
    vi.useRealTimers();
    // Deliver commitData for the hovered hash → previewCommit gets set
    postFromHost('commitData', { commit: commit({
        hash: 'parent1', subject: 'parent subject', author: { name: 'Bob', email: 'b@x.com', date: '2024-01-01T00:00:00Z' },
      }) });
    await waitFor(() => {
      expect(container.querySelector('.commit-hover-card')).not.toBeNull();
    });
  });

  it('leaving the hover card closes the preview', async () => {
    vi.useFakeTimers();
    commitStore.commits = [commit({ hash: 'parent1', subject: 'parent commit' })];
    const { container } = render(CommitDetails, { commit: commit({ parents: ['parent1'] }) });
    await openCommitTab(container);
    await waitUntil(() => container.querySelector('.parent-link'));
    // Cached commit → preview shows directly after delay
    await fireEvent.mouseEnter(container.querySelector('.parent-link')!, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    vi.useRealTimers();
    await waitUntil(() => container.querySelector('.commit-hover-card'));
    await fireEvent.mouseLeave(container.querySelector('.commit-hover-card')!);
    await waitFor(() => {
      expect(container.querySelector('.commit-hover-card')).toBeNull();
    });
  });
});

describe('CommitDetails — resize handle', () => {
  it('mousedown on resize handle starts a drag, mousemove updates width, mouseup stops', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.resize-handle'));
    const handle = container.querySelector<HTMLDivElement>('.resize-handle')!;
    const filesPanel = container.querySelector<HTMLDivElement>('.files-panel')!;
    const startWidth = parseInt(filesPanel.style.width);
    await fireEvent.mouseDown(handle, { clientX: 200 });
    await fireEvent.mouseMove(document, { clientX: 280, buttons: 1 });
    const after = parseInt(filesPanel.style.width);
    expect(after).toBeGreaterThan(startWidth);
    await fireEvent.mouseUp(document);
    // After mouseup, further mousemove should not change width
    const settled = parseInt(filesPanel.style.width);
    await fireEvent.mouseMove(document, { clientX: 500, buttons: 1 });
    expect(parseInt(filesPanel.style.width)).toBe(settled);
  });
});

describe('CommitDetails — details tab request', () => {
  it('switches to the requested tab and clears the request', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    uiStore.detailsTabRequest = { hash: 'h1', tab: 'changes' };
    await waitFor(() => {
      const active = container.querySelector('.top-tab.active')?.textContent ?? '';
      expect(active.toLowerCase()).toContain('change');
    });
    expect(uiStore.detailsTabRequest).toBeNull();
  });
});

describe('CommitDetails — avatars', () => {
  it('renders author and committer avatars by default', async () => {
    const { container } = render(CommitDetails, {
      commit: commit({
        committer: { name: 'Bob', email: 'b@x.com', date: '2024-01-15T11:00:00Z' },
      }),
    });
    await waitFor(() => expect(container.querySelector('.person-name')).toBeTruthy());
    expect(container.querySelectorAll('img.avatar-lg').length).toBe(2);
  });

  it('hides avatars but keeps author and committer names when avatars are off', async () => {
    avatarStore.setMode('off');
    globalThis.__postedMessages = [];
    const { container } = render(CommitDetails, {
      commit: commit({
        committer: { name: 'Bob', email: 'b@x.com', date: '2024-01-15T11:00:00Z' },
      }),
    });
    await waitFor(() => expect(container.querySelector('.person-name')).toBeTruthy());
    expect(container.querySelector('img.avatar-lg')).toBeFalsy();
    const names = Array.from(container.querySelectorAll('.person-name')).map(el => el.textContent ?? '');
    expect(names.some(n => n.includes('Alice'))).toBe(true);
    expect(names.some(n => n.includes('Bob'))).toBe(true);
    expect(
      globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'getAvatars')
    ).toBe(false);
  });
});

describe('CommitDetails - motion', () => {
  afterEach(() => { vi.restoreAllMocks(); uiStore.commitDetailsDefaultTab = 'commit'; });

  /** The elements that faded in, by class. */
  function spyFades() {
    const animate = vi.spyOn(Element.prototype, 'animate').mockReturnValue({} as Animation);
    return (selector: string) => animate.mock.contexts.filter(el => (el as Element).matches(selector)).length;
  }

  it('shows the info of another commit at once', async () => {
    const { container, rerender } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    const content = container.querySelector('.commit-tab-content');
    const fades = spyFades();
    await rerender({ commit: commit({ hash: 'h2' }) });
    expect(fades('.commit-tab-content')).toBe(0);
    // Nor as a new element, which `.motion-content` would fade in.
    expect(container.querySelector('.commit-tab-content')).toBe(content);
  });

  it('keeps the files and their number until those of another commit are there, but not for long', async () => {
    uiStore.commitDetailsDefaultTab = 'changes';
    vi.useFakeTimers();
    try {
      const { container, rerender } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
      const list = container.querySelector<HTMLElement>('.files-list')!;
      const shown = () => [container.querySelector('.tab-count')?.textContent, ...[...list.querySelectorAll('.file-name')].map(el => el.textContent)];
      deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
      await tick();
      expect(shown()).toEqual(['1', 'a.ts']);
      const count = container.querySelector('.tab-count');
      const fades = spyFades();
      list.scrollTop = 50;

      await rerender({ commit: commit({ hash: 'h2' }) });
      expect(shown()).toEqual(['1', 'a.ts']);
      // A click would open the file in the wrong commit.
      expect(list.inert).toBe(true);
      deliverCommitDiff('h2', [{ path: 'b.ts', status: 'M' }, { path: 'c.ts', status: 'M' }]);
      await tick();
      expect(shown()).toEqual(['2', 'b.ts', 'c.ts']);
      expect([list.inert, list.scrollTop]).toEqual([false, 0]);
      expect(fades('.files-list')).toBe(0);
      expect(container.querySelector('.tab-count')).toBe(count);

      // One that takes long, or fails: the files fade in when they come.
      await rerender({ commit: commit({ hash: 'h3' }) });
      vi.advanceTimersByTime(200);
      await tick();
      expect(shown()).toEqual([undefined]);
      const before = fades('.files-list');
      deliverCommitDiff('h3', [{ path: 'd.ts', status: 'M' }]);
      await tick();
      expect(shown()).toEqual(['1', 'd.ts']);
      expect(fades('.files-list')).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});
