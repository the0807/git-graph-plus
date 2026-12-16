import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { homedir } from 'os';
import * as path from 'path';
import { mkdtempSync, writeFileSync, truncateSync } from 'fs';
import { tmpdir } from 'os';

// The handlers' own logic (routing between git calls, stash-around-fast-forward,
// stale-response guards, path checks, toasts) tested against a fake
// PanelContext. Wiring through MainPanel is covered by MainPanel.test.ts.
const V = vi.hoisted(() => ({
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  showSaveDialog: vi.fn(async (): Promise<unknown> => undefined),
  executeCommand: vi.fn(async () => undefined),
  writeText: vi.fn(async () => undefined),
  writeFile: vi.fn(async () => undefined),
}));

vi.mock('vscode', () => ({
  window: {
    showInformationMessage: V.showInformationMessage,
    showWarningMessage: V.showWarningMessage,
    showErrorMessage: V.showErrorMessage,
    showSaveDialog: V.showSaveDialog,
  },
  commands: { executeCommand: V.executeCommand },
  env: { clipboard: { writeText: V.writeText } },
  workspace: { fs: { writeFile: V.writeFile } },
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  l10n: { t: (id: string) => id },
}));

import { MESSAGE_HANDLERS, type PanelContext } from '..';
import { SequenceGuard } from '../../../utils/sequence-guard';
import { resolveRepoRelativePath, assertSafeArgPath } from '../../../utils/path-validation';
import { initL10n } from '../../../utils/l10n';
import type { ExtensionMessage, WebviewMessage } from '../../../utils/message-bus';
import { GitError } from '../../../git/git-error';
import { setLogSink } from '../../../utils/log';

initL10n(path.resolve(__dirname, '../../../..'));

const REPO = mkdtempSync(path.join(tmpdir(), 'ggp-handlers-'));

function makeCtx() {
  const calls: Record<string, Mock> = {};
  // Any GitService method is a mock resolving to undefined unless a test sets it.
  const git = new Proxy(calls, {
    get: (target, key: string) => (target[key] ??= vi.fn(async () => undefined)),
  });
  const posted: ExtensionMessage[] = [];
  const ctx = {
    gitService: git,
    repoPath: REPO,
    post: vi.fn((m: ExtensionMessage) => { posted.push(m); }),
    postOperationComplete: vi.fn(),
    postShowModal: vi.fn(),
    refreshAll: vi.fn(async () => {}),
    maybeWriteCommitGraph: vi.fn(),
    postLfsData: vi.fn(async () => {}),
    abbrev: vi.fn(async (ref: string) => ref.slice(0, 7)),
    resolveRepoRelativePath: (rel: unknown, op: string) => resolveRepoRelativePath(REPO, rel, op),
    assertSafeArgPath: (p: unknown, op: string) => assertSafeArgPath(p, op),
    sequences: {
      commitFiles: new SequenceGuard(),
      fileDiff: new SequenceGuard(),
    },
  };
  return { ctx: ctx as unknown as PanelContext, ctxMocks: ctx, git: calls, gitProxy: git, posted };
}

let h: ReturnType<typeof makeCtx>;

function send(message: WebviewMessage): Promise<void> {
  const handler = MESSAGE_HANDLERS[message.type] as (ctx: PanelContext, m: WebviewMessage) => Promise<void> | void;
  return Promise.resolve(handler(h.ctx, message));
}

/** Make the next call to a GitService method resolve with `value`. */
function gitReturns(method: string, ...values: unknown[]) {
  const fn = (h.gitProxy as Record<string, Mock>)[method];
  for (const v of values) fn.mockResolvedValueOnce(v);
  return fn;
}

beforeEach(() => {
  vi.clearAllMocks();
  h = makeCtx();
});

describe('remotes handlers', () => {
  it('fetch passes prune, then completes, writes the commit-graph and refreshes', async () => {
    await send({ type: 'fetch', payload: { remote: 'origin', prune: true } });
    expect(h.git.fetch).toHaveBeenCalledWith('origin', { prune: true });
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('fetch');
    expect(h.ctxMocks.maybeWriteCommitGraph).toHaveBeenCalled();
    expect(h.ctxMocks.refreshAll).toHaveBeenCalled();
  });

  it('pull with stash leaves it to git --autostash, which restores the changes after any conflict', async () => {
    await send({ type: 'pull', payload: { stash: true, rebase: true } });
    expect(h.git.pull).toHaveBeenCalledWith(undefined, undefined, { rebase: true, autostash: true });
    expect(h.git.stashSave).toBeUndefined();
    expect(h.git.stashPop).toBeUndefined();
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('pull');
  });

  it('push picks push-up-to-commit, the current branch, or an explicit remote/branch', async () => {
    gitReturns('pushCommit', { pushed: true });
    gitReturns('pushCurrentBranch', { pushed: true });
    await send({ type: 'push', payload: { commit: 'abc', remote: 'origin', force: 'with-lease' } });
    expect(h.git.pushCommit).toHaveBeenCalledWith('abc', 'origin', { force: 'with-lease' });

    await send({ type: 'push', payload: {} });
    expect(h.git.pushCurrentBranch).toHaveBeenCalledWith({ force: undefined });

    await send({ type: 'push', payload: { remote: 'fork', branch: 'feat', setUpstream: true } });
    expect(h.git.push).toHaveBeenCalledWith('fork', 'feat', { force: undefined, setUpstream: true });
  });

  it('getCommitRange answers the request, with an empty list when git fails', async () => {
    const range = { kind: 'between', from: 'HEAD', to: 'topic' } as const;
    gitReturns('commitRange', { commits: [], total: 4 });
    await send({ type: 'getCommitRange', payload: { range, requestId: 'r1' } });
    expect(h.git.commitRange).toHaveBeenCalledWith(range);
    (h.gitProxy as Record<string, Mock>).commitRange.mockRejectedValueOnce(new GitError('bad', 128, ['log']));
    await send({ type: 'getCommitRange', payload: { range, requestId: 'r2' } });
    expect(h.posted.filter(m => m.type === 'commitRangeData').map(m => m.payload)).toEqual([
      { requestId: 'r1', commits: [], total: 4 },
      { requestId: 'r2', commits: [], total: 0, failed: true },
    ]);
  });

  it('answers a failed read with failed instead of no reply, so the webview stops waiting', async () => {
    (h.gitProxy as Record<string, Mock>).getRebaseCommits.mockRejectedValueOnce(new Error('boom'));
    (h.gitProxy as Record<string, Mock>).stats.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'getRebaseCommits', payload: { base: 'abc', requestId: 'r1' } });
    expect(h.posted.find(m => m.type === 'rebaseCommitsData')?.payload).toEqual({ requestId: 'r1', commits: [], failed: true });
    const ctx = h.ctx as unknown as { sequences: Record<string, SequenceGuard> };
    ctx.sequences.stats = new SequenceGuard();
    await send({ type: 'getStats', payload: { requestId: 's1' } });
    expect(h.posted.find(m => m.type === 'statsData')?.payload).toEqual({ requestId: 's1', stats: null });
  });

  it('logs why a best-effort read failed instead of dropping the error', async () => {
    const logged: string[] = [];
    setLogSink(line => logged.push(line));
    try {
      (h.gitProxy as Record<string, Mock>).commitRange.mockRejectedValueOnce(new GitError('bad revision', 128, ['log']));
      (h.gitProxy as Record<string, Mock>).resetImpact.mockRejectedValueOnce(new Error('boom'));
      await send({ type: 'getCommitRange', payload: { range: { kind: 'between', from: 'a', to: 'b' }, requestId: 'r' } });
      await send({ type: 'getResetImpact', payload: { ref: 'abc', requestId: 'r' } });
    } finally {
      setLogSink(null);
    }
    expect(logged).toEqual([
      expect.stringContaining('reading the commit range failed'),
      expect.stringContaining('reading the reset impact failed: boom'),
    ]);
  });

  it('getSquashMergeMessage answers with git\'s message, or empty when git fails', async () => {
    gitReturns('squashMergeMessage', 'Squashed commit of the following:\n');
    await send({ type: 'getSquashMergeMessage', payload: { source: 'topic', requestId: 'r1' } });
    (h.gitProxy as Record<string, Mock>).squashMergeMessage.mockRejectedValueOnce(new GitError('bad', 128, ['log']));
    await send({ type: 'getSquashMergeMessage', payload: { source: 'gone', requestId: 'r2' } });
    expect(h.posted.filter(m => m.type === 'squashMergeMessageData').map(m => m.payload)).toEqual([
      { requestId: 'r1', message: 'Squashed commit of the following:\n' },
      { requestId: 'r2', message: '' },
    ]);
  });

  it('push fails instead of reporting success when no remote could be picked', async () => {
    gitReturns('pushCurrentBranch', { pushed: false, reason: 'ambiguous-remote' });
    await expect(send({ type: 'push', payload: {} })).rejects.toMatchObject({ reason: 'ambiguous-remote' });
    expect(V.showInformationMessage).not.toHaveBeenCalled();
  });

  it('publishing a new branch with several unconfigured remotes reports why it was skipped', async () => {
    gitReturns('publishBranch', { pushed: false, reason: 'ambiguous-remote' });
    await send({ type: 'createBranch', payload: { name: 'feat', publish: true } });
    expect(h.posted.find(m => m.type === 'error')).toMatchObject({
      payload: { message: expect.stringContaining('several remotes') },
    });
  });

  it('tag push and remote tag delete go to one remote, or to all without one', async () => {
    await send({ type: 'pushTag', payload: { name: 'v1', remote: 'origin' } });
    await send({ type: 'pushTag', payload: { name: 'v2' } });
    expect(h.git.pushTag).toHaveBeenCalledWith('v1', 'origin');
    expect(h.git.pushTagToAllRemotes).toHaveBeenCalledWith('v2');

    await send({ type: 'deleteRemoteTag', payload: { name: 'v1', remote: 'origin' } });
    await send({ type: 'deleteRemoteTag', payload: { name: 'v2' } });
    expect(h.git.deleteRemoteTag).toHaveBeenCalledWith('v1', 'origin');
    expect(h.git.deleteTagFromAllRemotes).toHaveBeenCalledWith('v2');
  });
});

describe('workspace handlers', () => {
  it('stashSave reports "no changes" when no stash was created', async () => {
    gitReturns('stashList', [], []);
    await send({ type: 'stashSave', payload: { message: 'wip' } });
    expect(h.posted).toContainEqual({ type: 'error', payload: { message: 'No local changes to stash' } });
    expect(h.ctxMocks.postOperationComplete).not.toHaveBeenCalled();
  });

  it('stashSave completes when the stash list grew', async () => {
    gitReturns('stashList', [], [{ index: 0 }]);
    await send({ type: 'stashSave', payload: { message: 'wip', includeUntracked: true } });
    expect(h.git.stashSave).toHaveBeenCalledWith('wip', true, undefined);
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('stashSave');
  });

  it('stashApply pops when asked to drop, applies otherwise', async () => {
    await send({ type: 'stashApply', payload: { index: 1, drop: true } });
    await send({ type: 'stashApply', payload: { index: 2, drop: false } });
    expect(h.git.stashPop).toHaveBeenCalledWith(1);
    expect(h.git.stashApply).toHaveBeenCalledWith(2);
  });

  it('worktreeAdd expands ~ and refuses an option-like path', async () => {
    await send({ type: 'worktreeAdd', payload: { path: '~/wt/feat', branch: 'feat' } });
    expect(h.git.worktreeAdd).toHaveBeenCalledWith(homedir() + '/wt/feat', 'feat', undefined);

    await expect(send({ type: 'worktreeAdd', payload: { path: '--upload-pack=x', branch: 'feat' } })).rejects.toThrow();
    expect(h.git.worktreeAdd).toHaveBeenCalledTimes(1);
  });

  it('worktreeRemove deletes the linked branch after the worktree, with -D only when forced', async () => {
    await send({ type: 'worktreeRemove', payload: { path: '/wt/feat', deleteBranch: 'feat' } });
    expect(h.git.worktreeRemove).toHaveBeenCalledWith('/wt/feat');
    expect(h.git.deleteBranch).toHaveBeenLastCalledWith('feat', false);
    await send({ type: 'worktreeRemove', payload: { path: '/wt/feat', deleteBranch: 'feat', forceDeleteBranch: true } });
    expect(h.git.deleteBranch).toHaveBeenLastCalledWith('feat', true);
  });

  it('worktreeRemove keeps an unmerged branch and says so, but still completes', async () => {
    (h.gitProxy as Record<string, Mock>).deleteBranch.mockRejectedValueOnce(
      new GitError("error: the branch 'feat' is not fully merged.\n", 1, ['branch', '-d', 'feat']),
    );
    await send({ type: 'worktreeRemove', payload: { path: '/wt/feat', deleteBranch: 'feat' } });
    expect(h.posted.find(m => m.type === 'error')).toMatchObject({
      payload: { message: expect.stringContaining("Branch 'feat' is not fully merged, so it was kept") },
    });
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('worktreeRemove');
  });

  it('worktreeRemove and deleteBranch refuse an option-like worktree path', async () => {
    await expect(send({ type: 'worktreeRemove', payload: { path: '--force' } })).rejects.toThrow();
    await expect(send({ type: 'deleteBranch', payload: { name: 'feat', worktreePath: '-x' } })).rejects.toThrow();
    expect(h.git.worktreeRemove?.mock.calls ?? []).toHaveLength(0);
    expect(h.git.deleteBranch?.mock.calls ?? []).toHaveLength(0);
  });

  it('flowAction routes start/finish per flow type and rejects unknown ones', async () => {
    await send({ type: 'flowAction', payload: { flowType: 'release', action: 'start', name: '1.0' } });
    await send({ type: 'flowAction', payload: { flowType: 'hotfix', action: 'finish', name: '1.0.1' } });
    expect(h.git.flowStart).toHaveBeenCalledWith('release', '1.0');
    expect(h.git.flowFinish).toHaveBeenCalledWith('hotfix', '1.0.1');
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('flow-finish');

    await expect(send({ type: 'flowAction', payload: { flowType: 'bugfix', action: 'start', name: 'x' } })).rejects.toThrow('Unknown flow type');
    await expect(send({ type: 'flowAction', payload: { flowType: 'feature', action: 'publish', name: 'x' } })).rejects.toThrow('Unknown flow action');
  });

  it('checkFlowStatus posts what git-flow reports', async () => {
    gitReturns('flowStatus', { installed: false, initialized: false, config: null });
    await send({ type: 'checkFlowStatus' });
    expect(h.posted).toContainEqual({ type: 'flowStatus', payload: { installed: false, initialized: false, config: null } });
  });

  it('getLfsFiles resets the lock backoff only when asked to recheck', async () => {
    await send({ type: 'getLfsFiles' });
    expect(h.git.resetLfsLocksBackoff).toBeUndefined();
    await send({ type: 'getLfsFiles', payload: { recheckLocks: true } });
    expect(h.git.resetLfsLocksBackoff).toHaveBeenCalled();
    expect(h.ctxMocks.postLfsData).toHaveBeenCalledTimes(2);
  });
});

describe('details handlers', () => {
  it('getCommitDiff drops a file list that arrives after a newer request', async () => {
    let releaseFirst!: (v: unknown) => void;
    const showCommitFiles = (h.gitProxy as Record<string, Mock>).showCommitFiles;
    showCommitFiles
      .mockImplementationOnce(() => new Promise(r => { releaseFirst = r; }))
      .mockResolvedValueOnce([{ path: 'b.ts' }]);
    const first = send({ type: 'getCommitDiff', payload: { hash: 'old' } });
    await send({ type: 'getCommitDiff', payload: { hash: 'new' } });
    releaseFirst([{ path: 'a.ts' }]);
    await first;
    expect(h.posted).toEqual([{ type: 'commitDiffData', payload: { hash: 'new', files: [{ path: 'b.ts' }] } }]);
  });

  it('a slow compare does not replace the file list of a newer compare', async () => {
    let releaseFirst!: (v: unknown) => void;
    (h.gitProxy as Record<string, Mock>).diffFiles
      .mockImplementationOnce(() => new Promise(r => { releaseFirst = r; }))
      .mockResolvedValueOnce([{ path: 'cd.ts' }]);
    const first = send({ type: 'compareCommits', payload: { ref1: 'a', ref2: 'b' } });
    await send({ type: 'compareCommits', payload: { ref1: 'c', ref2: 'd' } });
    releaseFirst([{ path: 'ab.ts' }]);
    await first;
    expect(h.posted).toEqual([{ type: 'commitDiffData', payload: { hash: '', files: [{ path: 'cd.ts' }] } }]);
  });

  it('a multi-commit file list is dropped once a compare supersedes it', async () => {
    let releaseFirst!: (v: unknown) => void;
    (h.gitProxy as Record<string, Mock>).multiCommitFiles
      .mockImplementationOnce(() => new Promise(r => { releaseFirst = r; }));
    gitReturns('diffFiles', [{ path: 'cd.ts' }]);
    const first = send({ type: 'getMultiCommitFiles', payload: { hashes: ['x', 'y', 'z'] } });
    await send({ type: 'compareToWorking', payload: { hash: 'c' } });
    releaseFirst([{ path: 'm.ts', status: 'M', commits: [{ commit: 'x' }] }]);
    await first;
    expect(h.posted).toEqual([{ type: 'commitDiffData', payload: { hash: '', files: [{ path: 'cd.ts' }] } }]);
  });

  it('getMultiCommitFileSections echoes the file and commits it answered for', async () => {
    gitReturns('multiCommitFileSections', [{ commit: 'x', diff: { file: 'm.ts' } }]);
    await send({ type: 'getMultiCommitFileSections', payload: { file: 'm.ts', commits: [{ commit: 'x' }] } });
    expect(h.posted).toEqual([{ type: 'multiCommitFileSectionsData', payload: { file: 'm.ts', commits: [{ commit: 'x' }], sections: [{ commit: 'x', diff: { file: 'm.ts' } }] } }]);
  });

  it('getUncommittedFileDiff keys the diff by side and file', async () => {
    gitReturns('getUncommittedFileDiff', { file: 'a.ts' });
    await send({ type: 'getUncommittedFileDiff', payload: { file: 'a.ts', staged: true } });
    expect(h.posted[0]).toEqual({ type: 'fileDiffData', payload: { hash: 'UNCOMMITTED', file: 'a.ts', key: 'staged:a.ts', diff: { file: 'a.ts' } } });
  });

  it('getCompareFileDiff asks for both sides of a rename and keys the diff by the requested path', async () => {
    gitReturns('diffCommits', [{ file: 'other.ts' }, { file: 'old.ts', newFile: 'new.ts' }]);
    await send({ type: 'getCompareFileDiff', payload: { ref1: 'a', ref2: 'b', file: 'new.ts', oldPath: 'old.ts' } });
    expect(h.git.diffCommits).toHaveBeenCalledWith('a', 'b', ['old.ts', 'new.ts']);
    expect(h.posted[0]).toMatchObject({ type: 'fileDiffData', payload: { file: 'new.ts', diff: { file: 'new.ts', newFile: 'new.ts' }, compare: { ref1: 'a', ref2: 'b' } } });
  });

  it('getCompareFileDiff compares to the working tree without ref2', async () => {
    gitReturns('diffCommitToWorking', []);
    await send({ type: 'getCompareFileDiff', payload: { ref1: 'a', ref2: null, file: 'x.ts' } });
    expect(h.git.diffCommitToWorking).toHaveBeenCalledWith('a', ['x.ts']);
    expect(h.posted[0]).toMatchObject({ payload: { file: 'x.ts', diff: null } });
  });

  it('openExternalDiff warns when no difftool is configured and reports a bad path', async () => {
    gitReturns('openExternalDiff', false);
    await send({ type: 'openExternalDiff', payload: { hash: 'abc', file: 'a.bin' } });
    expect(V.showWarningMessage).toHaveBeenCalled();

    await send({ type: 'openExternalDiff', payload: { hash: 'abc', file: '../outside' } });
    expect(V.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('escapes repository'));
    expect(h.git.openExternalDiff).toHaveBeenCalledTimes(1);
  });

  it('restoreStashFiles lists at most three names in its toast', async () => {
    await send({ type: 'restoreStashFiles', payload: { index: 0, paths: ['a/1.ts', '2.ts', '3.ts', '4.ts', '5.ts'] } });
    expect(V.showInformationMessage).toHaveBeenCalledWith('Restored 5 file(s) from stash@{0}: 1.ts, 2.ts, 3.ts +2 more');
  });

  it('saveCommitPatch names a partial patch and writes nothing when cancelled', async () => {
    gitReturns('formatPatch', 'PATCH');
    await send({ type: 'saveCommitPatch', payload: { hash: 'abcdef1234', paths: ['a.ts'] } });
    expect(V.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultUri: { fsPath: path.join(REPO, 'abcdef1-partial.patch') } }));
    expect(V.writeFile).not.toHaveBeenCalled();

    V.showSaveDialog.mockResolvedValueOnce({ fsPath: '/out.patch' });
    gitReturns('formatPatch', 'PATCH');
    await send({ type: 'saveCommitPatch', payload: { hash: 'abcdef1234' } });
    expect(V.writeFile).toHaveBeenCalledWith({ fsPath: '/out.patch' }, Buffer.from('PATCH', 'latin1'));
  });

  it('getImageAtRef reads a working-tree image inside the repo only', async () => {
    writeFileSync(path.join(REPO, 'logo.png'), Buffer.from([1, 2, 3]));
    await send({ type: 'getImageAtRef', payload: { ref: 'working', path: 'logo.png' } });
    await send({ type: 'getImageAtRef', payload: { ref: 'working', path: '../secret.png' } });
    expect(h.posted).toEqual([
      { type: 'imageData', payload: { ref: 'working', path: 'logo.png', base64: 'AQID', mimeType: 'image/png' } },
      { type: 'imageData', payload: { ref: 'working', path: '../secret.png', base64: '', mimeType: 'image/png' } },
    ]);
  });

  it('getImageAtRef does not ship a working-tree image over the size cap', async () => {
    const file = path.join(REPO, 'huge.png');
    writeFileSync(file, '');
    truncateSync(file, 50 * 1024 * 1024 + 1); // sparse: no real disk use
    await send({ type: 'getImageAtRef', payload: { ref: 'working', path: 'huge.png' } });
    expect(h.posted).toEqual([{ type: 'imageData', payload: { ref: 'working', path: 'huge.png', base64: '', mimeType: 'image/png' } }]);
  });

  it('getImageAtRef reads other refs through git and picks the MIME type by extension', async () => {
    gitReturns('getImageBase64', 'Zm9v');
    await send({ type: 'getImageAtRef', payload: { ref: 'HEAD', path: 'a/pic.JPG' } });
    expect(h.git.getImageBase64).toHaveBeenCalledWith('HEAD', 'a/pic.JPG');
    expect(h.posted[0]).toMatchObject({ payload: { base64: 'Zm9v', mimeType: 'image/jpeg' } });
  });

  it('copyFilePath copies the absolute path inside the repo', async () => {
    await send({ type: 'copyFilePath', payload: { file: 'src/a.ts' } });
    expect(V.writeText).toHaveBeenCalledWith(path.join(REPO, 'src/a.ts'));
  });
});

describe('push after an operation', () => {
  const cases: Array<{ name: string; message: WebviewMessage; done: string; force?: 'with-lease' }> = [
    { name: 'merge', message: { type: 'merge', payload: { branch: 'feat', pushAfter: true } }, done: "Merged 'feat'" },
    { name: 'rebase', message: { type: 'rebase', payload: { onto: 'main', pushAfter: true } }, done: "Rebased onto 'main'", force: 'with-lease' },
    { name: 'amendCommit', message: { type: 'amendCommit', payload: { pushAfter: true } }, done: 'Last commit amended', force: 'with-lease' },
    { name: 'cherryPick', message: { type: 'cherryPick', payload: { commit: 'abcdef123', pushAfter: true } }, done: 'Cherry-picked abcdef1' },
    { name: 'revert', message: { type: 'revert', payload: { commit: 'abcdef123', pushAfter: true } }, done: 'Reverted abcdef1' },
  ];

  it.each(cases)('$name pushes with the right force and says so', async ({ message, force }) => {
    gitReturns('pushCurrentBranch', { pushed: true });
    await send(message);
    expect(h.git.pushCurrentBranch).toHaveBeenCalledWith({ force });
    expect(V.showInformationMessage).toHaveBeenCalledWith(expect.stringMatching(/ and pushed$/));
  });

  it.each(cases)('$name with no remote says the push was skipped, not that it pushed', async ({ message, done }) => {
    gitReturns('pushCurrentBranch', { pushed: false, reason: 'no-remote' });
    await send(message);
    expect(V.showInformationMessage).toHaveBeenCalledWith(`${done}. Skipped push: No remote is configured.`);
    expect(h.ctxMocks.postShowModal).not.toHaveBeenCalled();
  });

  it.each(cases)('$name with several unconfigured remotes skips the push and opens Push to pick one', async ({ message, done }) => {
    gitReturns('pushCurrentBranch', { pushed: false, reason: 'ambiguous-remote' });
    await send(message);
    expect(V.showInformationMessage).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${done.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\. Skipped push: There are several remotes`)));
    expect(h.ctxMocks.postShowModal).toHaveBeenCalledWith({ modal: 'push' });
  });

  it.each(cases)('$name reports a failed push with the cleaned-up git error', async ({ message, done }) => {
    (h.gitProxy as Record<string, Mock>).pushCurrentBranch.mockRejectedValueOnce(
      new GitError('fatal: rejected\n', 1, ['push']),
    );
    await send(message);
    const error = h.posted.find(m => m.type === 'error');
    // Not the raw "git push failed (exit 1): fatal: rejected" text.
    expect(error).toMatchObject({ payload: { message: expect.stringMatching(/the follow-up push failed: rejected$/) } });
    expect(V.showInformationMessage).toHaveBeenCalledWith(done);
  });

  it('does not push after a cherry-pick or revert that made no commit', async () => {
    await send({ type: 'cherryPick', payload: { commit: 'abc', noCommit: true, pushAfter: true } });
    await send({ type: 'revert', payload: { commit: 'abc', noCommit: true, pushAfter: true } });
    expect(h.git.pushCurrentBranch).toBeUndefined();
  });
});

describe('conflict status', () => {
  it('stageFile and refreshConflicts re-post which conflicted files are resolved', async () => {
    (h.ctxMocks as Record<string, unknown>).allConflictFiles = ['a.ts', 'b.ts'];
    gitReturns('getConflictFiles', ['b.ts'], []);
    gitReturns('getOperationState', { type: 'rebase' }, { type: 'rebase' });

    await send({ type: 'stageFile', payload: { file: 'a.ts' } });
    await send({ type: 'refreshConflicts' });
    expect(h.git.stageFile).toHaveBeenCalledWith('a.ts');
    expect(h.posted).toEqual([
      { type: 'conflictData', payload: { operation: 'rebase', files: [{ path: 'a.ts', resolved: true }, { path: 'b.ts', resolved: false }] } },
      { type: 'conflictData', payload: { operation: 'rebase', files: [{ path: 'a.ts', resolved: true }, { path: 'b.ts', resolved: true }] } },
    ]);
  });

  it('posts nothing without known conflicts or once the operation has ended', async () => {
    (h.ctxMocks as Record<string, unknown>).allConflictFiles = [];
    await send({ type: 'refreshConflicts' });
    expect(h.git.getConflictFiles).toBeUndefined();

    (h.ctxMocks as Record<string, unknown>).allConflictFiles = ['a.ts'];
    gitReturns('getConflictFiles', []);
    gitReturns('getOperationState', { type: null });
    await send({ type: 'refreshConflicts' });
    expect(h.posted).toEqual([]);
  });
});

describe('deleteBranch', () => {
  // The upstream lives in the branch's config, which deleting the branch removes.
  it('deletes the upstream on its own remote and name, read before the local branch goes', async () => {
    const order: string[] = [];
    (h.gitProxy as Record<string, Mock>).branches.mockImplementationOnce(async () => {
      order.push('branches');
      return [{ name: 'feat', remote: false, upstream: 'fork/team/feat-old' }, { name: 'fork/team/feat-old', remote: 'fork' }];
    });
    gitReturns('remotes', [{ name: 'origin' }, { name: 'fork' }]);
    (h.gitProxy as Record<string, Mock>).deleteBranch.mockImplementationOnce(async () => { order.push('deleteBranch'); });
    await send({ type: 'deleteBranch', payload: { name: 'feat', deleteRemote: true } });
    expect(order).toEqual(['branches', 'deleteBranch']);
    expect(h.git.deleteRemoteBranch).toHaveBeenCalledWith('team/feat-old', 'fork');
  });

  it('without an upstream deletes the same-named branch on the remote that has it, and reports a failure', async () => {
    gitReturns('branches', [{ name: 'feat', remote: false }, { name: 'upstream/feat', remote: 'upstream' }]);
    gitReturns('remotes', [{ name: 'origin' }, { name: 'upstream' }]);
    (h.gitProxy as Record<string, Mock>).deleteRemoteBranch.mockRejectedValueOnce(new Error('denied'));
    await send({ type: 'deleteBranch', payload: { name: 'feat', deleteRemote: true } });
    expect(h.git.deleteRemoteBranch).toHaveBeenCalledWith('feat', 'upstream');
    expect(h.posted).toContainEqual(expect.objectContaining({ type: 'error' }));
  });
});

describe('local changes before switching the working tree', () => {
  it('checkout keeps changes with --merge, stashes them with untracked files, or discards tracked changes only', async () => {
    await send({ type: 'checkout', payload: { ref: 'a', localChanges: 'keep' } });
    expect(h.git.checkout).toHaveBeenLastCalledWith('a', { merge: true });

    await send({ type: 'checkout', payload: { ref: 'b', localChanges: 'stash' } });
    expect(h.git.stashSave).toHaveBeenCalledWith('Auto-stash before checkout', true);
    expect(h.git.checkout).toHaveBeenLastCalledWith('b', {});

    await send({ type: 'checkout', payload: { ref: 'c', localChanges: 'discard' } });
    // Like `git checkout -f`: tracked changes go, untracked files are not cleaned.
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.checkout).toHaveBeenLastCalledWith('c', { force: true });
    expect(h.git.clean).toBeUndefined();

    await send({ type: 'checkout', payload: { ref: 'd' } });
    expect(h.git.checkout).toHaveBeenLastCalledWith('d', {});
    expect(h.git.stashSave).toHaveBeenCalledTimes(1);
  });

  it('createBranch with checkout carries changes over for keep and drops them for discard', async () => {
    await send({ type: 'createBranch', payload: { name: 'x', checkout: true, localChanges: 'keep' } });
    expect(h.git.createAndCheckoutBranch).toHaveBeenLastCalledWith('x', undefined, { merge: true });
    await send({ type: 'createBranch', payload: { name: 'y', checkout: true, localChanges: 'stash' } });
    expect(h.git.createAndCheckoutBranch).toHaveBeenLastCalledWith('y', undefined, {});
    expect(h.git.stashSave).toHaveBeenCalled();
    await send({ type: 'createBranch', payload: { name: 'z', checkout: true, localChanges: 'discard' } });
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.createAndCheckoutBranch).toHaveBeenLastCalledWith('z', undefined, { force: true });
  });

  it('discard drops tracked changes even when no checkout follows (drag onto the current branch)', async () => {
    gitReturns('branches', [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h' }]);
    await send({ type: 'dragMerge', payload: { source: 'topic', target: 'main', localChanges: 'discard' } });
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.checkout).toBeUndefined();
    expect(h.git.merge).toHaveBeenCalledWith('topic', { noFf: true });
  });

  it('fast-forward with discard forces the checkout after dropping tracked changes', async () => {
    await send({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main', localChanges: 'discard' } });
    expect(h.git.reset).toHaveBeenCalledWith('HEAD', 'hard');
    expect(h.git.checkout).toHaveBeenCalledWith('main', { force: true });
  });
});
