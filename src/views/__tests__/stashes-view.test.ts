import { describe, it, expect, vi } from 'vitest';
import { StashesViewProvider } from '../stashes-view';
import type { StashEntry } from '../../git/types';
import { mockSvc } from './view-fixtures';

vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock());

describe('StashesViewProvider', () => {
  it('labels stashes by index and carries the message', async () => {
    const stashList: StashEntry[] = [{ index: 0, message: 'WIP', date: '2024-01-01', hash: 'abc123' }];
    const items = await new StashesViewProvider(mockSvc({ stashList })).getChildren();
    expect(items[0].label).toBe('stash@{0}');
    expect(items[0].description).toBe('WIP');
    expect(items[0].command?.command).toBe('gitGraphPlus.showStashInGraph');
    expect(items[0].command?.arguments).toEqual([{ stash: stashList[0], index: 0 }]);
  });

  it('shows a readable date in the tooltip, not the raw ISO string', async () => {
    const stashList: StashEntry[] = [{ index: 0, message: 'WIP', date: '2024-01-15T10:00:00+09:00', hash: 'abc123' }];
    const items = await new StashesViewProvider(mockSvc({ stashList })).getChildren();
    const tip = String(items[0].tooltip);
    expect(tip.startsWith('WIP\n')).toBe(true);
    expect(tip).not.toContain('2024-01-15T10:00:00');
    expect(tip).toContain('2024');
  });
});
