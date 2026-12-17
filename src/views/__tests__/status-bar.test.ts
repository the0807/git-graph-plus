import { describe, it, expect, vi } from 'vitest';
import * as vscode from 'vscode';
import { StatusBarManager } from '../status-bar';

vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock());

describe('StatusBarManager', () => {
  it('creates a right-aligned status item wired to the open command, and disposes it', () => {
    const createFn = vscode.window.createStatusBarItem as unknown as ReturnType<typeof vi.fn>;
    const mgr = new StatusBarManager();
    expect(createFn).toHaveBeenCalledWith('gitGraphPlus.open', 2 /* Right */, 0);
    const item = createFn.mock.results.at(-1)!.value;
    expect(item.name).toBe('Git Graph+');
    expect(item.text).toBe('$(git-merge)');
    expect(item.command).toBe('gitGraphPlus.open');
    // The same words as the Open command (l10n is mocked to return the key).
    expect(item.tooltip).toBe('openGitGraphPlus');
    expect(item.show).toHaveBeenCalled();
    mgr.dispose();
    expect(item.dispose).toHaveBeenCalled();
  });
});
