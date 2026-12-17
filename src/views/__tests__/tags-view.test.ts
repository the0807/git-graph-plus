import { describe, it, expect, vi } from 'vitest';
import { TagsViewProvider } from '../tags-view';
import type { TagInfo } from '../../git/types';
import { mockSvc, themeId } from './view-fixtures';

vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock());

describe('TagsViewProvider', () => {
  it('maps tags to items with short-hash description and a show-in-graph click', async () => {
    // tags() returns git's %(objectname:short): with core.abbrev=10 that is 10
    // chars, and the view shows it as git abbreviated it.
    const tags: TagInfo[] = [{ name: 'v1.0', hash: 'abcdef1234', isAnnotated: true, message: 'release' }];
    const items = await new TagsViewProvider(mockSvc({ tags })).getChildren();
    expect(items[0].label).toBe('v1.0');
    expect(items[0].description).toBe('abcdef1234');
    expect(items[0].command?.command).toBe('gitGraphPlus.showRefInGraph');
    expect(items[0].command?.arguments).toEqual([{ hash: 'abcdef1234' }]);
    expect(themeId(items[0])).toBe('tag');
  });
});
