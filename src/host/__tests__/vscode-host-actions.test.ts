import { describe, it, expect, vi, beforeEach } from 'vitest';

interface FakeTerminal { name: string; exitStatus: undefined; creationOptions: { cwd: string }; show: ReturnType<typeof vi.fn>; sendText: ReturnType<typeof vi.fn> }

const H = vi.hoisted(() => ({
  executeCommand: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
  showTextDocument: vi.fn(async () => undefined),
  showSaveDialog: vi.fn(async (_options: unknown): Promise<unknown> => undefined),
  showOpenDialog: vi.fn(async (_options: unknown): Promise<unknown> => undefined),
  writeFile: vi.fn(async (_uri: unknown, _bytes: Uint8Array) => {}),
  mergeEditor: true,
  terminal: null as FakeTerminal | null,
}));
vi.mock('vscode', () => ({
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  commands: { executeCommand: H.executeCommand },
  window: {
    showTextDocument: H.showTextDocument, showSaveDialog: H.showSaveDialog, showOpenDialog: H.showOpenDialog,
    terminals: [],
    createTerminal: (options: { name: string; cwd: string }) => {
      H.terminal = { name: options.name, exitStatus: undefined, creationOptions: { cwd: options.cwd }, show: vi.fn(), sendText: vi.fn() };
      return H.terminal;
    },
  },
  workspace: { getConfiguration: () => ({ get: () => H.mergeEditor }), fs: { writeFile: H.writeFile } },
}));
vi.mock('../../utils/l10n', () => ({ t: (key: string) => key }));

import * as path from 'path';
import { vscodeHostActions as actions } from '../vscode-host-actions';

beforeEach(() => { vi.clearAllMocks(); H.mergeEditor = true; H.terminal = null; });

describe('vscodeHostActions', () => {
  it('opens a worktree in a new window and a file in the file manager', async () => {
    await actions.openWorktree('/w');
    await actions.revealInFileManager('/w/a.ts');
    expect(H.executeCommand.mock.calls).toEqual([
      ['vscode.openFolder', { fsPath: '/w' }, { forceNewWindow: true }],
      ['revealFileInOS', { fsPath: '/w/a.ts' }],
    ]);
  });

  it('opens a conflicted file in the merge editor, or as text when that is off or fails', async () => {
    await actions.openConflictFile('/r/a.ts');
    expect(H.executeCommand).toHaveBeenCalledWith('git.openMergeEditor', { fsPath: '/r/a.ts' });
    expect(H.showTextDocument).not.toHaveBeenCalled();

    H.executeCommand.mockRejectedValueOnce(new Error('no such command'));
    await actions.openConflictFile('/r/a.ts');
    expect(H.showTextDocument).toHaveBeenCalledTimes(1);

    H.mergeEditor = false;
    H.executeCommand.mockClear();
    await actions.openConflictFile('/r/a.ts');
    expect(H.executeCommand).not.toHaveBeenCalled();
    expect(H.showTextDocument).toHaveBeenCalledTimes(2);
  });

  it('writes a saved file byte for byte, and nothing when cancelled', async () => {
    const file = { folder: '/r', name: 'x.patch', content: 'a\xff', encoding: 'latin1' as const };
    await actions.saveFile(file);
    expect(H.writeFile).not.toHaveBeenCalled();

    const target = { fsPath: '/elsewhere/x.patch' };
    H.showSaveDialog.mockResolvedValueOnce(target);
    await actions.saveFile(file);
    expect(H.showSaveDialog).toHaveBeenLastCalledWith({ defaultUri: { fsPath: path.join('/r', 'x.patch') }, filters: { patchFiles: ['patch'] } });
    expect(H.writeFile).toHaveBeenCalledWith(target, Buffer.from([0x61, 0xff]));
  });

  it('gives the picked folder, or null when cancelled', async () => {
    expect(await actions.pickFolder!('/from')).toBeNull();
    H.showOpenDialog.mockResolvedValueOnce([{ fsPath: '/picked' }]);
    expect(await actions.pickFolder!(undefined)).toBe('/picked');
  });

  it('shows a terminal in the repository, running a command only if given one', () => {
    actions.runInTerminal!('Git Flow', '/r', 'brew install x');
    expect(H.terminal!.creationOptions.cwd).toBe('/r');
    expect(H.terminal!.show).toHaveBeenCalledTimes(1);
    expect(H.terminal!.sendText.mock.calls).toEqual([['brew install x']]);

    actions.runInTerminal!('Git Graph+', '/r');
    expect(H.terminal!.sendText).not.toHaveBeenCalled();
  });
});
