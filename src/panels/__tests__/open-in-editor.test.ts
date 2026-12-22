import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';

const V = vi.hoisted(() => ({ executeCommand: vi.fn(async () => undefined), showWarningMessage: vi.fn(), openPreview: vi.fn(async (_uri: unknown) => {}) }));

vi.mock('../../host/file-previews', () => ({ openPreview: V.openPreview }));
vi.mock('vscode', () => {
  const uri = (fsPath: string, extra: Record<string, string> = {}) => ({
    scheme: 'file', fsPath, query: '', ...extra,
    with(change: Record<string, string>) { return uri(this.fsPath, { ...extra, ...change }); },
  });
  return {
    Uri: { file: (p: string) => uri(p) },
    commands: { executeCommand: V.executeCommand },
    window: { showWarningMessage: V.showWarningMessage },
    l10n: { t: (id: string) => id },
  };
});

import { openFileInEditor, openCompareDiffInEditor, previewFileInEditor, type EditorHost } from '../open-in-editor';
import { initL10n } from '../../utils/l10n';

initL10n(path.resolve(__dirname, '../../..'));

const REPO = mkdtempSync(path.join(tmpdir(), 'ggp-open-'));
afterAll(() => { rmSync(REPO, { recursive: true, force: true }); });
writeFileSync(path.join(REPO, 'here.ts'), '');

const EMPTY_TREE = '4b825dc6';
const git = {
  fileExistsAtRef: vi.fn(async (_ref: string, _file: string) => true),
  resolveDiffBaseRef: vi.fn(async (ref: string) => `${ref}^`),
  getEmptyTreeRef: vi.fn(async () => EMPTY_TREE),
};
const host = {
  gitService: git,
  resolveRepoRelativePath: (rel: string) => path.resolve(REPO, rel),
  abbrev: async (ref: string) => ref.slice(0, 7),
} as unknown as EditorHost;

interface FakeUri { scheme: string; fsPath: string; query: string }
const refOf = (u: unknown) => (JSON.parse((u as FakeUri).query) as { ref: string }).ref;
const lastCall = (command: string) => V.executeCommand.mock.calls.filter(c => (c as unknown[])[0] === command).at(-1) as unknown[] | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  git.fileExistsAtRef.mockImplementation(async () => true);
});

describe('openFileInEditor', () => {
  it('opens the working-tree copy when it exists', async () => {
    await openFileInEditor(host, 'here.ts', 'abc1234');
    const uri = lastCall('vscode.open')![1] as FakeUri;
    expect(uri.scheme).toBe('file');
    expect(git.fileExistsAtRef).not.toHaveBeenCalled();
  });

  it("falls back to the parent's copy when the commit itself deleted the file", async () => {
    git.fileExistsAtRef.mockImplementation(async (ref: string) => ref === 'abc1234^');
    await openFileInEditor(host, 'gone.ts', 'abc1234');
    expect(refOf(lastCall('vscode.open')![1])).toBe('abc1234^');
  });

  it('warns instead of opening when the file is nowhere to be found', async () => {
    git.fileExistsAtRef.mockImplementation(async () => false);
    await openFileInEditor(host, 'gone.ts', 'abc1234');
    expect(lastCall('vscode.open')).toBeUndefined();
    expect(V.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining("Cannot open 'gone.ts'"));
  });

  it('warns without a ref when the working-tree copy is gone', async () => {
    await openFileInEditor(host, 'gone.ts');
    expect(lastCall('vscode.open')).toBeUndefined();
    expect(V.showWarningMessage).toHaveBeenCalledTimes(1);
  });
});

describe('openCompareDiffInEditor', () => {
  it('diffs a commit against the working tree, the working side being the file on disk', async () => {
    await openCompareDiffInEditor(host, 'here.ts', 'abc1234', 'working');
    const [, left, right, title] = lastCall('vscode.diff')!;
    expect(refOf(left)).toBe('abc1234');
    expect((right as FakeUri).scheme).toBe('file');
    expect(title).toBe('here.ts (abc1234 ↔ Working Tree)');
  });

  it('resolves a multi-selection\'s `<commit>^` base, which a root commit lacks, as a commit diff\'s', async () => {
    git.resolveDiffBaseRef.mockResolvedValueOnce(EMPTY_TREE);
    await openCompareDiffInEditor(host, 'here.ts', 'root000^', 'abc1234');
    expect(git.resolveDiffBaseRef).toHaveBeenCalledWith('root000');
    expect(refOf(lastCall('vscode.diff')![1])).toBe(EMPTY_TREE);
  });

  it('shows a file deleted from the working tree as empty instead of failing to open it', async () => {
    await openCompareDiffInEditor(host, 'gone.ts', 'working', 'abc1234');
    const right = lastCall('vscode.diff')![2];
    expect(refOf(right)).toBe(EMPTY_TREE);
  });

  it('reads a side that lacks the file from the empty tree, and the left side at a rename\'s old path', async () => {
    git.fileExistsAtRef.mockImplementation(async (ref: string) => ref === 'aaaaaaa');
    await openCompareDiffInEditor(host, 'new.ts', 'aaaaaaa', 'bbbbbbb', 'old.ts');
    const [, left, right] = lastCall('vscode.diff')!;
    expect(git.fileExistsAtRef).toHaveBeenCalledWith('aaaaaaa', 'old.ts');
    expect((left as FakeUri).fsPath).toBe(path.resolve(REPO, 'old.ts'));
    expect(refOf(left)).toBe('aaaaaaa');
    expect(refOf(right)).toBe(EMPTY_TREE);
  });
});

describe('previewFileInEditor', () => {
  const previewed = () => V.openPreview.mock.calls.at(-1)?.[0] as FakeUri | undefined;

  it("shows the commit's copy even when the working tree has the file", async () => {
    await previewFileInEditor(host, 'here.ts', 'abc1234');
    expect(refOf(previewed())).toBe('abc1234');
  });

  it("shows the parent's copy of a file the commit deleted", async () => {
    git.fileExistsAtRef.mockImplementation(async (ref: string) => ref === 'abc1234^');
    await previewFileInEditor(host, 'here.ts', 'abc1234');
    expect(refOf(previewed())).toBe('abc1234^');
  });

  it('shows the working-tree copy without a commit', async () => {
    await previewFileInEditor(host, 'here.ts');
    expect(previewed()?.scheme).toBe('file');
  });

  it('says so when there is no such file', async () => {
    git.fileExistsAtRef.mockImplementation(async () => false);
    await previewFileInEditor(host, 'gone.ts');
    await previewFileInEditor(host, 'gone.ts', 'abc1234');
    expect(V.openPreview).not.toHaveBeenCalled();
    expect(V.showWarningMessage).toHaveBeenCalledTimes(2);
  });
});
