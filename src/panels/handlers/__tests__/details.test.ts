import { describe, it, expect, vi, type Mock } from 'vitest';
import * as path from 'path';
import { writeFileSync, truncateSync } from 'fs';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { V } from './handlers.vscode-mock';
import { REPO, useHandlerHarness } from './handlers.helpers';
import { worktreeRowHash } from '../../../git/uncommitted';
import { setHostActions } from '../../../host/host-actions';
import { vscodeHostActions } from '../../../host/vscode-host-actions';

setHostActions(vscodeHostActions);

const { h, send, gitReturns } = useHandlerHarness();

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
    expect(h.posted.filter(m => m.type === 'commitDiffData')).toEqual([{ type: 'commitDiffData', payload: { hash: 'new', files: [{ path: 'b.ts' }] } }]);
  });

  it('follows a file list with its line counts, but not one that was left meanwhile', async () => {
    const git = h.gitProxy as Record<string, Mock>;
    const lines = [{ path: 'a.ts', added: 2, deleted: 1 }];
    let release!: (v: unknown) => void;
    git.showCommitFiles.mockResolvedValue([{ path: 'a.ts', status: 'M' }]);
    git.commitLines.mockImplementationOnce(() => new Promise(r => { release = r; })).mockResolvedValueOnce(lines);
    const first = send({ type: 'getCommitDiff', payload: { hash: 'old' } });
    await vi.waitFor(() => expect(git.commitLines).toHaveBeenCalledWith('old'));
    await send({ type: 'getCommitDiff', payload: { hash: 'new' } });
    release([{ path: 'a.ts', added: 9, deleted: 9 }]);
    await first;
    expect(h.posted.filter(m => m.type === 'fileLinesData')).toEqual([{ type: 'fileLinesData', payload: { hash: 'new', lines } }]);
  });

  it('shows the files also when their lines cannot be counted', async () => {
    const git = h.gitProxy as Record<string, Mock>;
    git.diffFiles.mockResolvedValueOnce([{ path: 'a.ts', status: 'M' }]);
    git.comparedLines.mockRejectedValueOnce(new Error('too large'));
    await send({ type: 'compareCommits', payload: { ref1: 'a', ref2: 'b' } });
    expect(h.posted.map(m => m.type)).toEqual(['commitDiffData']);
  });

  it('getUncommittedDiff drops an answer that arrives after a newer one', async () => {
    let releaseFirst!: (v: unknown) => void;
    const getUncommittedDiff = (h.gitProxy as Record<string, Mock>).getUncommittedDiff;
    const newer = { staged: [{ path: 'a.ts', status: 'M' }], unstaged: [] };
    getUncommittedDiff
      .mockImplementationOnce(() => new Promise(r => { releaseFirst = r; }))
      .mockResolvedValueOnce(newer);
    const first = send({ type: 'getUncommittedDiff' });
    await send({ type: 'getUncommittedDiff' });
    releaseFirst({ staged: [], unstaged: [] });
    await first;
    expect(h.posted).toEqual([{ type: 'uncommittedDiffData', payload: newer }]);
  });

  it('tells the view waiting for a diff that it could not be read, besides the error', async () => {
    const git = h.gitProxy as Record<string, Mock>;
    git.showCommitDiff.mockRejectedValueOnce(new Error('bad object'));
    git.diffCommits.mockRejectedValueOnce(new Error('bad object'));
    git.multiCommitFileSections.mockRejectedValueOnce(new Error('bad object'));
    const commits = [{ commit: 'h1' }];
    await expect(send({ type: 'getFileDiff', payload: { hash: 'h1', file: 'a.ts' } })).rejects.toThrow('bad object');
    await expect(send({ type: 'getCompareFileDiff', payload: { ref1: 'a', ref2: 'b', file: 'a.ts' } })).rejects.toThrow('bad object');
    await expect(send({ type: 'getMultiCommitFileSections', payload: { file: 'a.ts', commits } })).rejects.toThrow('bad object');
    expect(h.posted).toEqual([
      { type: 'fileDiffData', payload: { hash: 'h1', file: 'a.ts', diff: null, failed: true } },
      { type: 'fileDiffData', payload: { hash: '', file: 'a.ts', diff: null, failed: true, compare: { ref1: 'a', ref2: 'b' } } },
      { type: 'multiCommitFileSectionsData', payload: { file: 'a.ts', commits, sections: [], failed: true } },
    ]);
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
    expect(h.posted.filter(m => m.type === 'commitDiffData')).toEqual([{ type: 'commitDiffData', payload: { hash: '', files: [{ path: 'cd.ts' }] } }]);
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
    expect(h.posted.filter(m => m.type === 'commitDiffData')).toEqual([{ type: 'commitDiffData', payload: { hash: '', files: [{ path: 'cd.ts' }] } }]);
  });

  it('getMultiCommitFileSections echoes the file and commits it answered for', async () => {
    gitReturns('multiCommitFileSections', [{ commit: 'x', diff: { file: 'm.ts' } }]);
    await send({ type: 'getMultiCommitFileSections', payload: { file: 'm.ts', commits: [{ commit: 'x' }] } });
    expect(h.posted).toEqual([{ type: 'multiCommitFileSectionsData', payload: { file: 'm.ts', commits: [{ commit: 'x' }], sections: [{ commit: 'x', diff: { file: 'm.ts' } }] } }]);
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

  it('getFileDiff posts the diff of the asked file, not of the source it was copied from', async () => {
    gitReturns('showCommitDiff', [{ file: 'a.txt', hunks: [] }, { file: 'copy.txt', oldFile: 'a.txt', hunks: [] }]);
    await send({ type: 'getFileDiff', payload: { hash: 'abc', file: 'copy.txt', oldPath: 'a.txt' } });
    expect(h.posted[0]).toMatchObject({ payload: { file: 'copy.txt', diff: { file: 'copy.txt', oldFile: 'a.txt' } } });
  });

  it('openExternalDiff warns when no difftool is configured and reports a bad path', async () => {
    gitReturns('openExternalDiff', 'none');
    await send({ type: 'openExternalDiff', payload: { file: 'a.bin', target: { hash: 'abc' } } });
    expect(V.showWarningMessage).toHaveBeenCalled();

    await send({ type: 'openExternalDiff', payload: { file: '../outside', target: { hash: 'abc' } } });
    expect(V.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('escapes repository'));
    await send({ type: 'openExternalDiff', payload: { file: 'a.bin', oldPath: '../outside', target: { hash: 'abc' } } });
    expect(V.showErrorMessage).toHaveBeenCalledTimes(2);
    expect(h.git.openExternalDiff).toHaveBeenCalledTimes(1);
  });

  it('openExternalDiff passes a comparison on, and says when the file is the same on both sides', async () => {
    gitReturns('openExternalDiff', 'unchanged');
    const target = { ref1: 'old', ref2: 'new' };
    await send({ type: 'openExternalDiff', payload: { file: 'b.bin', oldPath: 'a.bin', target } });
    expect(h.git.openExternalDiff).toHaveBeenCalledWith(target, 'b.bin', 'a.bin');
    expect(V.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('b.bin'));
  });

  it('restoreStashFiles lists at most three names in its toast', async () => {
    await send({ type: 'restoreStashFiles', payload: { hash: 'h0', index: 0, paths: ['a/1.ts', '2.ts', '3.ts', '4.ts', '5.ts'] } });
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

describe('the row of another worktree', () => {
  const ROW = worktreeRowHash('/wt');
  const placeIt = () => {
    const gitService = {
      uncommittedChanges: vi.fn(async () => ({ staged: 0, unstaged: 1, files: [{ path: 'a.ts', status: 'M' }] })),
      uncommittedFileDiff: vi.fn(async () => [{ file: 'a.ts', hunks: [] }]),
      openExternalDiff: vi.fn(async () => ({ opened: true })),
    };
    h.ctxMocks.worktreeChanges.place.mockReturnValue({ gitService, resolveRepoRelativePath: (rel: string) => `/wt/${rel}` });
    return gitService;
  };

  it('has its files and diffs read in that worktree', async () => {
    const service = placeIt();
    await send({ type: 'getCommitDiff', payload: { hash: ROW } });
    await send({ type: 'getFileDiff', payload: { hash: ROW, file: 'a.ts', staged: true } });
    await send({ type: 'openExternalDiff', payload: { file: 'a.ts', staged: true, target: { hash: ROW } } });
    expect(h.ctxMocks.worktreeChanges.onViewed).toHaveBeenCalledWith(ROW);
    expect(h.posted[0]).toEqual({ type: 'commitDiffData', payload: { hash: ROW, files: [{ path: 'a.ts', status: 'M' }] } });
    expect(h.posted[1]).toMatchObject({ type: 'fileDiffData', payload: { hash: ROW, file: 'a.ts', staged: true, diff: { file: 'a.ts' } } });
    expect(service.openExternalDiff).toHaveBeenCalledWith({ staged: true }, 'a.ts', undefined);
    expect(service.uncommittedFileDiff).toHaveBeenCalledWith('a.ts', true, undefined);
    expect(h.git.showCommitFiles).toBeUndefined();
    expect(h.git.showCommitDiff).toBeUndefined();
  });

  it('is refused when git lists no such worktree', async () => {
    h.ctxMocks.worktreeChanges.place.mockImplementation(() => { throw new Error('The worktree no longer exists'); });
    await expect(send({ type: 'getFileDiff', payload: { hash: ROW, file: 'a.ts' } })).rejects.toThrow('no longer exists');
    await expect(send({ type: 'revealInExplorer', payload: { file: 'a.ts', row: ROW } })).rejects.toThrow('no longer exists');
  });
});
